import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { cp, readdir, rename } from 'node:fs/promises'
import * as path from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { GeneratedBuildSchema, parseWorkflow, ValuesSchema, WorkflowSchema, type RunState } from '../../shared/dsl.js'
import type { AppData } from '../../shared/apps.js'
import { defaultWorkPool, type DeploymentEvent, type DeploymentStatus } from '../../shared/deployment.js'
import { requireName } from '../../shared/naming.js'
import { nameExecution } from './executionNames.js'
import type { GenerationUseCase } from './generation.js'
import { ports } from './packages.js'
import type { PythonClient } from './python.js'
import { hash, type WorkspaceAdapter } from './workspace.js'
import { DeploymentGateway } from './deploymentGateway.js'

const draftSchema = z.object({
  workflow: WorkflowSchema,
  name: z.string().trim().min(1).max(100),
  workPool: z.string().trim().min(1).max(255).default(defaultWorkPool),
  inputNodeIds: z.array(z.string()),
  outputNodeIds: z.array(z.string()).min(1, 'Select at least one output card'),
  port: z.number().int().min(1024).max(65535),
  intervalSeconds: z.number().int().min(1).max(31_536_000),
  outputPath: z.string().trim(),
}).strict()

type RecordOnDisk = DeploymentStatus & {
  kickoffId?: string; registeredId?: string; versionRoot?: string; gateway?: boolean; privatePort?: number
}
class DeploymentCrash extends Error {}
const workQueue = (pool: string) => pool === defaultWorkPool ? '' : 'modelos'

export class DeploymentUseCase {
  private workers = new Map<string, ChildProcess>()
  private workerRetries = new Map<string, NodeJS.Timeout>()
  private stopping = false
  private active = new Set<string>()
  private running = new Map<string, string | undefined>()
  private removing = new Set<string>()
  private pending = new Map<string, RecordOnDisk>()
  private ports = new Set<number>()
  private gateways = new Map<number, { id: string; gateway: DeploymentGateway }>()
  private unhealthySince = new Map<string, number>()

  constructor(readonly store: WorkspaceAdapter, readonly python: PythonClient, readonly generation: GenerationUseCase) {}

  async restoreWorker() {
    const folder = this.store.resolve('deployments')
    if (!await this.store.exists('deployments')) return
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (!entry.isDirectory() || !await this.store.exists(`deployments/${entry.name}/deployment.json`)) continue
      const record = await this.store.read<RecordOnDisk>(`deployments/${entry.name}/deployment.json`)
      if (record.phase === 'stopped') continue
      if (record.gateway && record.port && record.privatePort) {
        try { (await this.openGateway(record.port, record.id)).route(record.privatePort) }
        catch (error) { console.error(`Could not restore deployment port ${record.port}`, error) }
      }
      if (record.kickoffId && record.phase !== 'failed') this.ensureWorker(record.workPool ?? defaultWorkPool)
    }
  }

  async workPools(): Promise<string[]> {
    const response = await fetch(`${this.python.prefectUrl}/work_pools/filter`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}), signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) throw new Error('Could not load work pools from Prefect')
    const pools = await response.json() as { name: string; type: string; is_paused: boolean }[]
    return [defaultWorkPool, ...pools.filter(pool => pool.type === 'process' && !pool.is_paused && pool.name !== defaultWorkPool)
      .map(pool => pool.name).sort()]
  }

  async metadata(id: string): Promise<RecordOnDisk> {
    if (!z.string().uuid().safeParse(id).success || !await this.store.exists(`deployments/${id}/deployment.json`))
      throw Object.assign(new Error('Deployment not found'), { status: 404 })
    const root = `deployments/${id}`
    const record = await this.store.read<RecordOnDisk>(`${root}/deployment.json`)
    record.deployedAt ??= record.events?.find(event => event.level === 'success' &&
      (event.message.startsWith('Deployment is serving on port ') || event.message === 'Scheduled deployment is live.'))?.timestamp
    const snapshotPath = `${record.versionRoot ?? root}/snapshot.json`
    if (!await this.store.exists(snapshotPath)) return record
    const snapshot = await this.store.read<RunState['snapshot']>(snapshotPath)
    const workflow = snapshot.workflow
    const inputNodes = workflow.nodes.filter(node => node.kind !== 'output' && Object.values(record.inputs).some(input => input.name === node.name))
    const outputNodes = workflow.nodes.filter(node => node.kind === 'output' && record.outputs.includes(node.name))
    const settings = { name: record.name, workPool: record.workPool ?? defaultWorkPool, port: record.port ?? 8080,
      intervalSeconds: record.intervalSeconds ?? 300, outputPath: record.outputPath ? path.relative(this.store.root, record.outputPath) : '',
      inputNodeIds: inputNodes.map(node => node.id), outputNodeIds: outputNodes.map(node => node.id) }
    const selected = record.settings ?? settings
    if (!record.canvasId || !Object.values(record.inputs).some(input => input.control))
      this.bindings(record, snapshot, selected.inputNodeIds, selected.outputNodeIds)
    return { ...record, canvasId: workflow.id, canvasName: workflow.name, settings: selected,
      createdAt: record.createdAt ?? snapshot.build.created_at }
  }

  async list(canvasId?: string) {
    if (!await this.store.exists('deployments')) return []
    const entries = await readdir(this.store.resolve('deployments'), { withFileTypes: true })
    const ids = (await Promise.all(entries.filter(entry => entry.isDirectory() && z.string().uuid().safeParse(entry.name).success)
      .map(async entry => await this.store.exists(`deployments/${entry.name}/deployment.json`) ? entry.name : undefined)))
      .filter((id): id is string => !!id)
    const records = await Promise.all(ids.map(id => this.metadata(id)))
    return Promise.all(records.filter(record => !canvasId || record.canvasId === canvasId)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
      .map(async record => {
        const pending = this.active.has(record.id) ? this.pending.get(record.id) : undefined
        const current = pending ?? record
        const history = await this.history(record.id)
        try {
          const status = await this.status(current)
          if (pending && pending.phase !== 'ready' && status.phase === 'ready')
            return { ...status, history, phase: 'starting' as const, docsUrl: undefined }
          return { ...status, history }
        }
        catch { return { ...current, history, phase: 'failed' as const, error: 'Prefect status unavailable' } }
      }))
  }

  async data(id: string): Promise<AppData> {
    const record = await this.metadata(id)
    const latest = `${record.versionRoot ?? `deployments/${id}`}/latest.json`
    if (record.mode === 'http') return await this.store.exists(latest) ? { latest: await this.store.read(latest) } : {}
    if (!record.outputPath) return {}
    const output = path.relative(this.store.root, record.outputPath)
    if (!await this.store.exists(output)) return {}
    const history = await this.store.read<NonNullable<AppData['history']>>(output)
    return { history: Object.fromEntries(Object.entries(history).map(([name, entries]) => [name, entries.slice(-60)])) }
  }

  async run(id: string, body: unknown): Promise<AppData> {
    const record = await this.metadata(id)
    if (this.removing.has(id) || this.running.has(id) || record.mode !== 'http' || this.active.has(id) && !record.gateway)
      throw Object.assign(new Error('The HTTP deployment is not ready'), { status: 409 })
    const values = z.record(ValuesSchema).parse(body)
    this.running.set(id, record.versionRoot)
    try {
      if ((await this.status(record)).phase !== 'ready')
        throw Object.assign(new Error('The HTTP deployment is not ready'), { status: 409 })
      if (!record.versionRoot)
        throw Object.assign(new Error('Redeploy this canvas to enable running from an app'), { status: 409 })
      const response = await fetch(`http://127.0.0.1:${record.privatePort ?? record.port}/run`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values),
        signal: AbortSignal.timeout(120_000),
      })
      if (!response.ok) {
        const error = await response.json() as { error?: string }
        throw Object.assign(new Error(error.error ?? 'Deployment run failed'), { status: response.status })
      }
      await response.json()
      const latest = `${record.versionRoot}/latest.json`
      return { latest: await this.store.read<NonNullable<AppData['latest']>>(latest) }
    } finally {
      this.running.delete(id)
    }
  }

  async start(value: unknown, replaceId?: string): Promise<DeploymentStatus> {
    const draft = draftSchema.parse(value)
    const workflow = parseWorkflow(draft.workflow)
    const previous = replaceId ? await this.metadata(replaceId) : undefined
    if (previous && (previous.canvasId !== workflow.id || (!previous.registeredId && previous.phase !== 'stopped'))) throw new Error('Select a deployment of this canvas')
    const id = previous?.id ?? randomUUID()
    if (this.active.has(id) || this.running.has(id))
      throw Object.assign(new Error('Wait for the current deployment operation to finish'), { status: 409 })
    const root = `deployments/${id}`
    const versionRoot = `${root}/versions/${randomUUID()}`
    const mode = draft.inputNodeIds.length ? 'http' : 'scheduled'
    const outputPath = draft.outputPath || `deployments/${id}/results.json`
    const resultPath = mode === 'scheduled'
      ? this.store.resolve(/\.json$/i.test(outputPath) ? outputPath : path.join(outputPath, 'results.json'))
      : undefined
    const record: RecordOnDisk = {
      id, name: draft.name, workPool: draft.workPool, mode, phase: 'registering', inputs: {}, outputs: [],
      versionRoot, canvasId: workflow.id, canvasName: workflow.name, createdAt: new Date().toISOString(),
      settings: { name: draft.name, workPool: draft.workPool, inputNodeIds: draft.inputNodeIds, outputNodeIds: draft.outputNodeIds,
        port: draft.port, intervalSeconds: draft.intervalSeconds, outputPath: draft.outputPath },
      ...(mode === 'http' ? { port: draft.port, gateway: true } : { intervalSeconds: draft.intervalSeconds, outputPath: resultPath }),
    }
    record.previousVersion = previous?.phase === 'stopped' ? previous.previousVersion : previous?.deployedAt || previous?.phase === 'ready'
      ? this.versionKey(previous) : previous?.previousVersion
    return this.queue(record, () => this.prepare(record, workflow), previous)
  }

  private versionKey(record: RecordOnDisk) { return record.versionRoot ? path.basename(record.versionRoot) : 'original' }

  private queue(record: RecordOnDisk, prepare: () => Promise<void>, previous?: RecordOnDisk) {
    const id = record.id
    if (this.active.has(id) || this.running.has(id))
      throw Object.assign(new Error('Wait for the current deployment operation to finish'), { status: 409 })
    const reserved = [...new Set([previous?.port, record.port].filter((port): port is number => port !== undefined))]
    if (reserved.some(port => this.ports.has(port))) throw Object.assign(new Error('A deployment is already claiming this port'), { status: 409 })
    reserved.forEach(port => this.ports.add(port))
    this.active.add(id)
    this.pending.set(id, record)
    void this.publish(`deployments/${id}`, record, prepare, previous).catch(error => console.error('Could not save deployment failure', error)).finally(() => {
      this.active.delete(id)
      reserved.forEach(port => this.ports.delete(port))
    })
    return record
  }

  private async publish(root: string, record: RecordOnDisk, prepare: () => Promise<void>, previous?: RecordOnDisk) {
    let legacyStopped = false
    let openedPort: number | undefined
    let gateway: DeploymentGateway | undefined
    try {
      this.event(record, previous ? 'Preparing the replacement while the current deployment remains active.' : 'Preparing a deployment from the saved workflow.')
      if (!previous) await this.store.write(`${root}/deployment.json`, record)
      await prepare()
      this.event(record, 'Workflow code and settings are ready.', 'success')
      if (record.port !== undefined && (record.port !== previous?.port || previous.gateway || previous.phase === 'stopped')) {
        gateway = record.port === previous?.port ? this.gatewayFor(record.port, record.id) : undefined
        if (!gateway) {
          gateway = await this.openGateway(record.port, record.id)
          openedPort = record.port
          this.event(record, `Reserved public port ${record.port}.`)
        }
      }
      await this.launch(record.versionRoot!, record)
      await this.waitUntilReady(record)
      this.event(record, 'Startup run and readiness checks passed.', 'success')
      if (record.port !== undefined) record.privatePort = await this.listenerPort(record)
      if (previous?.port !== undefined && previous.phase !== 'stopped' && !previous.gateway && previous.port === record.port) {
        this.event(record, `Releasing the legacy listener on port ${record.port} for the handoff.`)
        legacyStopped = true
        await this.stopAndRelease(previous)
        gateway = await this.openGateway(record.port, record.id)
        openedPort = record.port
      }
      if (previous && (previous.deployedAt || previous.phase === 'ready')) await this.archive(previous)
      record.deployedAt = new Date().toISOString()
      this.event(record, record.port === undefined ? 'Scheduled deployment is live.' : `Deployment is serving on port ${record.port}.`, 'success')
      await this.store.write(`${root}/deployment.json`, { ...record, phase: 'ready' })
      if (gateway && record.privatePort) gateway.route(record.privatePort)
      this.pending.delete(record.id)
    } catch (error) {
      let message = error instanceof Error ? error.message : String(error)
      if (openedPort !== undefined) this.closeGateway(openedPort, record.id)
      if (record.registeredId) {
        try { await this.stopAndRelease(record) }
        catch (failure) { message += '. Could not stop the failed run: ' + String(failure) }
      }
      if (previous) {
        if (legacyStopped) {
          try {
            if (previous.port !== undefined) await this.waitForPort(previous.port, 30_000)
            await this.launch(previous.versionRoot ?? root, previous)
            await this.waitUntilReady(previous)
            await this.store.write(`${root}/deployment.json`, { ...previous, phase: 'ready' })
            message += '. Previous deployment restored.'
          } catch (failure) { message += '. Recovery failed: ' + String(failure) }
        }
        this.event(record, message, 'error')
        const failure = { ...record, phase: error instanceof DeploymentCrash ? 'crashed' as const : 'failed' as const, error: message }
        this.pending.set(record.id, failure)
        await this.store.write(`${root}/last-failure.json`, failure)
      } else {
        this.event(record, message, 'error')
        await this.store.write(`${root}/deployment.json`, { ...record, phase: error instanceof DeploymentCrash ? 'crashed' : 'failed', error: message })
        this.pending.delete(record.id)
      }
      return
    }
    if (previous && !legacyStopped && previous.phase !== 'stopped') {
      let retirementError: string | undefined
      try {
        const previousGateway = previous.port === undefined ? undefined : this.gatewayFor(previous.port, previous.id)
        if (previous.port !== undefined && previous.port !== record.port && previous.gateway) this.closeGateway(previous.port, previous.id)
        const deadline = Date.now() + 120_000
        while ((this.running.has(record.id) && this.running.get(record.id) === previous.versionRoot) ||
          (previous.privatePort && previousGateway?.busy(previous.privatePort))) {
          if (Date.now() > deadline) throw new Error('Previous requests are still running')
          await delay(250)
        }
        await this.stopAndRelease(previous)
        this.event(record, 'Previous deployment retired.', 'success')
      } catch (error) {
        retirementError = 'Replacement is live. Could not retire the previous version: ' + String(error)
        this.event(record, retirementError, 'error')
      }
      await this.store.write(`${root}/deployment.json`, { ...record, phase: 'ready', error: retirementError })
    }
  }

  private event(record: RecordOnDisk, message: string, level: DeploymentEvent['level'] = 'info') {
    record.events = [...(record.events ?? []), { timestamp: new Date().toISOString(), level, message }]
  }

  private archive(record: RecordOnDisk) {
    return this.store.write(`deployments/${record.id}/history/${this.versionKey(record)}.json`, record)
  }

  private async history(id: string) {
    const directory = `deployments/${id}/history`
    if (!await this.store.exists(directory)) return []
    return (await this.store.list<RecordOnDisk>(directory))
      .map(version => ({ name: version.name, deployedAt: version.deployedAt ?? version.createdAt }))
      .sort((a, b) => (b.deployedAt ?? '').localeCompare(a.deployedAt ?? ''))
  }

  async rollback(id: string) {
    const current = await this.metadata(id)
    if (this.active.has(id) || this.running.has(id)) throw Object.assign(new Error('Wait for the current deployment operation to finish'), { status: 409 })
    const root = `deployments/${id}`
    if (current.previousVersion) {
      const key = current.previousVersion
      if (key !== 'original') z.string().uuid().parse(key)
      const target = await this.store.read<RecordOnDisk>(`${root}/history/${key}.json`)
      const source = target.versionRoot ?? root
      const versionRoot = `${root}/versions/${randomUUID()}`
      const candidate: RecordOnDisk = {
        ...target, versionRoot, gateway: target.mode === 'http', phase: 'registering', createdAt: new Date().toISOString(),
        deployedAt: undefined, events: undefined, error: undefined, privatePort: undefined, docsUrl: undefined,
        kickoffId: undefined, registeredId: undefined, prefectRunUrl: undefined, prefectFlowUrl: undefined, prefectDeploymentUrl: undefined,
      }
      this.event(candidate, `Restoring the captured version of ${target.name}.`)
      return this.queue(candidate, async () => {
        await this.store.write(`${versionRoot}/snapshot.json`, await this.store.read(`${source}/snapshot.json`))
        await cp(this.store.resolve(`${source}/code`), this.store.resolve(`${versionRoot}/code`), { recursive: true })
        await this.store.write(`${versionRoot}/deployment.json`, candidate)
        await this.store.write(`${versionRoot}/listener.json`, { token: randomUUID() })
      }, current)
    }
    if (this.active.has(id) || this.running.has(id)) throw Object.assign(new Error('Wait for the current deployment operation to finish'), { status: 409 })
    this.active.add(id)
    this.removing.add(id)
    try {
      await this.stopAndRelease(current)
      if (current.gateway && current.port) this.closeGateway(current.port, current.id)
      const stopped: RecordOnDisk = { ...current, phase: 'stopped', error: undefined, docsUrl: undefined }
      this.event(stopped, 'Rolled back the deployment. Its listener or schedule has stopped.', 'success')
      await this.store.write(`${root}/deployment.json`, stopped)
      this.pending.delete(id)
      return stopped
    } finally {
      this.active.delete(id)
      this.removing.delete(id)
    }
  }

  async remove(id: string) {
    const record = await this.metadata(id)
    if (this.active.has(id) || this.running.has(id)) throw Object.assign(new Error('Wait for the current deployment operation to finish'), { status: 409 })
    this.active.add(id)
    this.removing.add(id)
    try {
      await this.stop(record)
      await this.releasePort(record, true)
      if (record.registeredId) {
        const response = await fetch(`${this.python.prefectUrl}/deployments/${record.registeredId}`, {
          method: 'DELETE', signal: AbortSignal.timeout(4000),
        })
        if (!response.ok && response.status !== 404) throw new Error('Could not remove the Prefect deployment')
      }
      const root = `deployments/${id}`
      await rename(this.store.resolve(`${root}/deployment.json`), this.store.resolve(`${root}/removed.json`))
      if (record.gateway && record.port) this.closeGateway(record.port, record.id)
      this.pending.delete(id)
      return { deleted: true }
    } finally {
      this.removing.delete(id)
      this.active.delete(id)
    }
  }

  private async openGateway(port: number, id: string) {
    const gateway = new DeploymentGateway()
    try { await gateway.open(port) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') throw new Error(`Port ${port} is already in use`)
      throw error
    }
    this.gateways.set(port, { id, gateway })
    return gateway
  }

  private gatewayFor(port: number, id: string) {
    const current = this.gateways.get(port)
    return current?.id === id ? current.gateway : undefined
  }

  private closeGateway(port: number, id: string) {
    const gateway = this.gatewayFor(port, id)
    if (!gateway) return
    gateway.close()
    this.gateways.delete(port)
  }

  private async prepare(record: RecordOnDisk, workflow: ReturnType<typeof parseWorkflow>) {
    const request = await this.generation.requestWorkflow(workflow)
    if (!request.workflow || !request.resolved) throw new Error('The deployment has no compiled workflow')
    const resolved = request.resolved
    const execution = nameExecution(resolved)
    const { root: scope } = resolved
    const root = record.versionRoot!
    const buildRoot = `generated/builds/${request.id}`
    const build = GeneratedBuildSchema.parse(await this.store.read(`${buildRoot}/build.json`))
    const snapshot: RunState['snapshot'] = { workflow: scope.workflow, resolved, execution, definitions: resolved.definitions, build }
    this.bindings(record, snapshot, record.settings!.inputNodeIds, record.settings!.outputNodeIds)
    for (const artifact of build.files) {
      const source = await this.store.text(`${buildRoot}/${artifact.path}`)
      if (hash(source) !== artifact.sha256) throw new Error(`Deployment artifact changed: ${artifact.path}`)
      await this.store.writeText(`${root}/code/${artifact.path}`, source)
    }
    await this.store.write(`${root}/snapshot.json`, snapshot)
    await this.store.write(`${root}/deployment.json`, record)
    await this.store.write(`${root}/listener.json`, { token: randomUUID() })
  }

  private bindings(record: RecordOnDisk, snapshot: RunState['snapshot'], inputIds: string[], outputIds: string[]) {
    if (!snapshot.resolved || !snapshot.execution) return
    const { root: scope } = snapshot.resolved
    const execution = snapshot.execution
    const selected = (ids: string[]) => [...new Set(ids)].map(id => {
      const node = scope.workflow.nodes.find(item => item.id === id)
      if (!node) throw new Error('A selected deployment card is missing')
      return node
    })
    record.inputs = Object.fromEntries(selected(inputIds).map(node => {
      const fields = ports(node, scope)
      if (node.kind === 'output' || !Object.keys(fields).length || Object.keys(scope.interfaces[node.id]?.inputs ?? {}).length ||
          scope.workflow.edges.some(edge => edge.to.node === node.id))
        throw new Error(`${node.name} is no longer a source node with outputs`)
      const key = requireName(node.name, scope.workflow.name)
      const projected = execution.graph.root.workflow.nodes.find(item => item.id === key)!
      const runtimePorts = projected.kind === 'node' && node.kind === 'node' && scope.children[node.id]
        ? execution.graph.definitions.find(item => item.id === projected.definition_id)!.outputs
        : fields
      const defaults = node.kind === 'variable' ? { [node.port]: node.value } : node.kind === 'variables' ? node.values : undefined
      const data = node.ui.data as { configs?: { min?: number; max?: number; stepSize?: number;
        bounds?: Record<string, { min?: number; max?: number }> }; display_names?: { outputs?: Record<string, string> } } | undefined
      const configs = data?.configs
      const range = (min = 0, max = 100, step = 1) => min < max
        ? { min, max, step: step > 0 ? step : 1 } : { min: 0, max: 100, step: 1 }
      const control = node.kind === 'variable' ? 'dial' : node.kind === 'variables' ? 'variables' : undefined
      const ranges = node.kind === 'variable' ? { [node.port]: range(configs?.min, configs?.max, configs?.stepSize) }
        : node.kind === 'variables' ? Object.fromEntries(Object.keys(runtimePorts).map(port =>
          [port, range(configs?.bounds?.[port]?.min, configs?.bounds?.[port]?.max)])) : undefined
      return [key, { name: node.name, sourceId: node.id, ports: runtimePorts, defaults, ranges, control, labels: data?.display_names?.outputs }]
    }))
    record.outputBindings = selected(outputIds).map(node => {
      if (node.kind !== 'output' || !scope.workflow.edges.some(edge => edge.to.node === node.id))
        throw new Error(`${node.name} must be an Output card with a connected input`)
      const projected = execution.graph.root.workflow.nodes.find(item => item.id === execution.names[node.id])!
      const projectedScope = { ...execution.graph.root, interfaces: snapshot.build.interfaces ?? {} }
      return { id: node.id, name: node.name, shape: ports(projected, projectedScope)[node.name] ?? ports(node, scope)[node.port] ?? 'json' }
    })
    record.outputs = record.outputBindings.map(output => output.name)
  }

  private async launch(root: string, record: RecordOnDisk) {
    this.event(record, `Registering with Prefect in work pool ${record.workPool ?? defaultWorkPool}.`)
    const health = await fetch(`${this.python.prefectUrl}/health`, { signal: AbortSignal.timeout(4000) })
      .catch(() => undefined)
    if (!health?.ok) throw new Error('The Prefect server is unavailable')
    const script = path.join(this.python.runtimeRoot, 'runtime', 'deployment.py')
    const pool = record.workPool ?? defaultWorkPool
    const registration = JSON.parse(await this.python.command([script, 'register', this.store.resolve(root), pool, workQueue(pool)])) as {
      deployment: string; kickoff: string
    }
    record.registeredId = registration.deployment
    record.kickoffId = registration.kickoff
    record.prefectDeploymentUrl = this.prefectUrl(`deployments/deployment/${registration.deployment}`)
    record.prefectRunUrl = this.prefectUrl(`runs/flow-run/${registration.kickoff}`)
    const run = await fetch(`${this.python.prefectUrl}/flow_runs/${registration.kickoff}`, { signal: AbortSignal.timeout(4000) })
    if (run.ok) {
      const { flow_id } = await run.json() as { flow_id: string }
      record.prefectFlowUrl = this.prefectUrl(`flows/flow/${flow_id}`)
    }
    record.phase = 'waiting'
    this.ensureWorker(pool)
    this.event(record, 'Registered with Prefect. Waiting for a Process worker.', 'success')
  }

  async read(id: string): Promise<DeploymentStatus> {
    const pending = this.pending.get(id)
    let record = pending ?? await this.metadata(id)
    const failurePath = `deployments/${id}/last-failure.json`
    if (!pending && record.phase !== 'stopped' && await this.store.exists(failurePath)) {
      const failure = await this.store.read<RecordOnDisk>(failurePath)
      if ((failure.createdAt ?? '') > (record.createdAt ?? '')) record = failure
    }
    const status = await this.status(record)
    return pending && pending.phase !== 'ready' && status.phase === 'ready'
      ? { ...status, phase: 'starting', docsUrl: undefined } : status
  }

  async current(id: string): Promise<DeploymentStatus> {
    return this.status(await this.metadata(id))
  }

  private async waitForPort(port: number, timeout: number) {
    const deadline = Date.now() + timeout
    do {
      const free = await new Promise<boolean>((resolve, reject) => {
        const server = createServer()
        server.once('error', (error: NodeJS.ErrnoException) => error.code === 'EADDRINUSE' ? resolve(false) : reject(error))
        server.listen(port, '127.0.0.1', () => server.close(error => error ? reject(error) : resolve(true)))
      })
      if (free) return
      if (Date.now() >= deadline) break
      await delay(500)
    } while (true)
    throw Object.assign(new Error(`Port ${port} is already in use`), { status: 409 })
  }

  private async releasePort(record: RecordOnDisk, allowUnowned = false) {
    const port = await this.listenerPort(record, true)
    if (port === undefined) return
    try { await this.waitForPort(port, 3000); return }
    catch (error) {
      if ((error as { status?: number }).status !== 409) throw error
    }
    const listener = `${record.versionRoot ?? `deployments/${record.id}`}/listener.json`
    if (await this.store.exists(listener)) {
      if (!await this.listenerReady(record)) {
        if (process.platform === 'win32' && await this.releaseLegacyWindowsPort(record, port)) {
          await this.waitForPort(port, 20_000)
          return
        }
        if (allowUnowned) return
        throw new Error(`Port ${port} is occupied and listener ownership could not be verified`)
      }
      const { token } = await this.store.read<{ token: string }>(listener)
      const response = await fetch(`http://127.0.0.1:${port}/_modelos/stop`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2000),
      }).catch(() => undefined)
      if (response?.status === 403) throw new Error(`Port ${record.port} belongs to a different listener`)
    } else if (process.platform !== 'win32' || !await this.releaseLegacyWindowsPort(record, port)) {
      if (allowUnowned) return
    }
    await this.waitForPort(port, 20_000)
  }

  private async stopAndRelease(record: RecordOnDisk) {
    await this.stop(record)
    await this.releasePort(record)
  }

  private async listenerPort(record: RecordOnDisk, includeStarting = false) {
    if (!record.gateway) return record.port
    if (record.privatePort) return record.privatePort
    const ready = `${record.versionRoot}/ready.json`
    if (await this.store.exists(ready))
      return z.number().int().min(1).max(65535).parse((await this.store.read<{ port: number }>(ready)).port)
    const bound = `${record.versionRoot}/bound.json`
    if (includeStarting && await this.store.exists(bound))
      return z.number().int().min(1).max(65535).parse((await this.store.read<{ port: number }>(bound)).port)
  }

  private async releaseLegacyWindowsPort(record: RecordOnDisk, port: number) {
    if (!record.kickoffId) return false
    const response = await fetch(`${this.python.prefectUrl}/flow_runs/${record.kickoffId}`, { signal: AbortSignal.timeout(4000) })
    if (!response.ok) return false
    const run = await response.json() as { infrastructure_pid?: string; parameters?: { folder?: string }; start_time?: string }
    const folder = this.store.resolve(record.versionRoot ?? `deployments/${record.id}`)
    const pid = Number(run.infrastructure_pid)
    const started = Date.parse(run.start_time ?? '')
    if (!Number.isSafeInteger(pid) || pid <= 0 || !Number.isFinite(started) ||
        !run.parameters?.folder || path.resolve(run.parameters.folder) !== folder) return false
    // Legacy listeners have no authenticated stop endpoint. Verify the Prefect process tree before releasing the socket.
    const script = `
      $listener = Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort ${port} -ErrorAction SilentlyContinue
      if (!$listener) { exit 0 }
      $process = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $listener.OwningProcess)
      if (!$process -or $process.CommandLine -notlike '*-m prefect.engine*') { exit 2 }
      $owner = $process
      while ($owner -and $owner.ProcessId -ne ${pid}) {
        $parent = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $owner.ParentProcessId)
        if (!$parent -or $parent.CreationDate -gt $owner.CreationDate) { exit 2 }
        $owner = $parent
      }
      if (!$owner -or [Math]::Abs(([DateTimeOffset]$owner.CreationDate).ToUnixTimeMilliseconds() - ${started}) -gt 120000) { exit 2 }
      Stop-Process -Id $process.ProcessId -ErrorAction Stop
    `
    try {
      await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true })
      return true
    } catch (error) {
      if ((error as { code?: number }).code === 2) return false
      throw error
    }
  }

  private async listenerReady(record: RecordOnDisk): Promise<boolean> {
    try {
      const port = await this.listenerPort(record)
      if (!port) return false
      const health = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) })
      if (!health.ok) return false
      const value = await health.json() as { id?: string; version?: string }
      return value.id === record.id && (!record.versionRoot || value.version === path.basename(record.versionRoot))
    } catch { return false }
  }

  private async stop(record: RecordOnDisk) {
    if (!record.registeredId) return
    const prefect = this.python.prefectUrl
    const headers = { 'Content-Type': 'application/json' }
    const paused = await fetch(`${prefect}/deployments/${record.registeredId}`, {
      method: 'PATCH', headers, body: JSON.stringify({ paused: true }), signal: AbortSignal.timeout(4000),
    })
    if (!paused.ok && paused.status !== 404) throw new Error('Could not pause the previous Prefect deployment')
    const response = await fetch(`${prefect}/flow_runs/filter`, {
      method: 'POST', headers, signal: AbortSignal.timeout(4000),
      body: JSON.stringify({ deployments: { id: { any_: [record.registeredId] } },
        flow_runs: { state: { type: { any_: ['RUNNING', 'PENDING', 'PAUSED', 'SCHEDULED', 'CANCELLING'] } } } }),
    })
    if (!response.ok) throw new Error('Could not find the previous Prefect runs')
    const runs = await response.json() as { id: string; state_type: string }[]
    for (const run of runs) {
      if (run.state_type === 'CANCELLING') continue
      const result = await fetch(`${prefect}/flow_runs/${run.id}/set_state`, {
        method: 'POST', headers, signal: AbortSignal.timeout(4000),
        body: JSON.stringify({ state: { type: run.state_type === 'SCHEDULED' ? 'CANCELLED' : 'CANCELLING' } }),
      })
      if (!result.ok || (await result.json() as { status: string }).status !== 'ACCEPT')
        throw new Error('Prefect refused to stop the previous run')
    }
    if (record.mode === 'scheduled') {
      let remaining = runs.filter(run => run.state_type !== 'SCHEDULED')
      const deadline = Date.now() + 30_000
      while (remaining.length) {
        remaining = (await Promise.all(remaining.map(async run => {
          const result = await fetch(`${prefect}/flow_runs/${run.id}`, { signal: AbortSignal.timeout(4000) })
          if (result.status === 404) return undefined
          if (!result.ok) throw new Error('Could not confirm that the scheduled run stopped')
          const { state_type } = await result.json() as { state_type: string }
          return ['COMPLETED', 'FAILED', 'CRASHED', 'CANCELLED'].includes(state_type) ? undefined : run
        }))).filter(run => run !== undefined)
        if (!remaining.length) break
        if (Date.now() > deadline) throw new Error('Prefect is still stopping the scheduled workflow')
        await delay(1000)
      }
    }
  }

  private async waitUntilReady(record: RecordOnDisk) {
    const deadline = Date.now() + 120_000
    let pickedUp = false
    while (Date.now() < deadline) {
      const current = await this.status(record)
      if (!pickedUp && (current.phase === 'starting' || current.phase === 'ready')) {
        this.event(record, 'Process worker picked up the run. Checking startup and readiness.')
        pickedUp = true
      }
      if (current.phase === 'ready') return
      if (current.phase === 'crashed') throw new DeploymentCrash(current.error ?? 'Deployment crashed')
      if (current.phase === 'failed') throw new Error(current.error ?? 'Deployment failed')
      await delay(1500)
    }
    throw new DeploymentCrash('Health check timed out. The deployment did not become ready within two minutes.')
  }

  private async status(record: RecordOnDisk): Promise<RecordOnDisk> {
    const id = record.id
    if (['failed', 'crashed', 'stopped'].includes(record.phase)) return record
    if (!record.kickoffId) return this.active.has(id) ? record : { ...record, phase: 'failed', error: 'The backend stopped during deployment registration' }
    this.ensureWorker(record.workPool ?? defaultWorkPool)
    const response = await fetch(`${this.python.prefectUrl}/flow_runs/${record.kickoffId}`, { signal: AbortSignal.timeout(4000) })
    if (response.status === 404) return { ...record, phase: 'failed', error: 'Prefect run is unavailable' }
    if (!response.ok) throw new Error('Could not read deployment status from Prefect')
    const run = await response.json() as { flow_id?: string; state_type: string; state?: { message?: string } }
    if (!record.prefectFlowUrl && run.flow_id)
      record = { ...record, prefectFlowUrl: this.prefectUrl('flows/flow/' + run.flow_id) }
    if (['FAILED', 'CRASHED', 'CANCELLED', 'CANCELLING'].includes(run.state_type))
      return { ...record, phase: run.state_type === 'CRASHED' || record.phase === 'ready' ? 'crashed' : 'failed',
        error: run.state?.message || `Prefect reported ${run.state_type.toLowerCase()}` }
    if (!['PENDING', 'RUNNING', 'COMPLETED'].includes(run.state_type)) return record
    let ready = false
    if (record.mode === 'http') {
      ready = await this.listenerReady(record) && (record.phase !== 'ready' || !record.gateway || !!this.gatewayFor(record.port!, record.id))
      if (record.phase === 'ready') {
        const key = record.kickoffId!
        if (ready) this.unhealthySince.delete(key)
        else {
          const since = this.unhealthySince.get(key) ?? Date.now()
          this.unhealthySince.set(key, since)
          if (Date.now() - since >= 10_000)
            return { ...record, phase: 'crashed', docsUrl: undefined, error: 'The deployment health check has been unresponsive for at least 10 seconds.' }
          return { ...record, phase: 'ready', docsUrl: undefined, error: 'The health check is not responding. Retrying…' }
        }
      }
    } else if (run.state_type === 'COMPLETED' && await this.store.exists(`${record.versionRoot ?? `deployments/${id}`}/ready.json`)) {
      const scheduled = await fetch(`${this.python.prefectUrl}/flow_runs/filter`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deployments: { id: { any_: [record.registeredId] } },
          sort: 'EXPECTED_START_TIME_DESC', limit: 10,
        }),
        signal: AbortSignal.timeout(4000),
      })
      if (!scheduled.ok) throw new Error('Could not verify the Prefect schedule')
      ready = (await scheduled.json() as { auto_scheduled: boolean }[]).some(run => run.auto_scheduled)
    }
    const docsUrl = ready && record.mode === 'http' && (!record.gateway || this.gatewayFor(record.port!, record.id))
      ? `http://127.0.0.1:${record.port}/docs` : undefined
    return { ...record, phase: ready ? 'ready' : 'starting', docsUrl }
  }

  private prefectUrl(relative: string): string {
    return this.python.prefectUrl.replace(/\/api\/?$/, '') + '/' + relative
  }

  private ensureWorker(pool: string) {
    if (this.workers.has(pool) || this.stopping) return
    clearTimeout(this.workerRetries.get(pool))
    this.workerRetries.delete(pool)
    const folder = this.store.resolve('deployments')
    const log = fs.openSync(path.join(folder, `worker-${hash(pool).slice(0, 12)}.log`), 'a')
    try {
      const queue = workQueue(pool)
      const worker = spawn(this.python.executable, ['-m', 'prefect', 'worker', 'start', '--pool', pool,
        ...(queue ? ['--work-queue', queue] : ['--type', 'process'])], {
        cwd: this.python.projectRoot, windowsHide: true, stdio: ['ignore', log, log],
        env: { ...process.env, PREFECT_API_URL: this.python.prefectUrl, PREFECT_SERVER_ALLOW_EPHEMERAL_MODE: 'false', PYTHONUTF8: '1' },
      })
      this.workers.set(pool, worker)
      worker.once('error', error => console.error('Could not start the modelOS Process worker', error))
      worker.once('close', () => {
        if (this.workers.get(pool) !== worker) return
        this.workers.delete(pool)
        if (!this.stopping) this.workerRetries.set(pool, setTimeout(() => this.ensureWorker(pool), 10_000))
      })
    } finally { fs.closeSync(log) }
  }

  shutdown() {
    this.stopping = true
    for (const { gateway } of this.gateways.values()) gateway.close()
    for (const retry of this.workerRetries.values()) clearTimeout(retry)
    for (const worker of this.workers.values()) worker.kill()
  }
}
