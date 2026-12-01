import { randomUUID } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'
import { CompilationRequiredError, GeneratedBuild, GeneratedBuildSchema, RunControl, RunState, parseWorkflow } from '../../shared/dsl.js'
import { WorkspaceAdapter, hash } from './workspace.js'
import { PythonClient } from './python.js'
import { allScopes, scopedId } from './packages.js'
import { GenerationUseCase } from './generation.js'
import { nameExecution } from './executionNames.js'
import { preserveOutputOrder, workflowSource } from '../../shared/naming.js'

export class RunUseCase {
  private active = new Map<string, ChildProcess>()
  constructor(readonly store: WorkspaceAdapter, readonly python: PythonClient, readonly generation: GenerationUseCase) {}

  async taskRunUrl(runId: string, nodeId: string, packageScope?: string): Promise<string> {
    const state = await this.read(runId)
    const execution = state.snapshot.execution
    if (execution && Object.values(execution.names).includes(nodeId)) {
      const taskId = state.prefect_tasks?.[nodeId]
      if (!taskId) throw new Error('This node has no Prefect task run in the selected simulation')
      return this.prefectTaskUrl(taskId)
    }
    const root = state.snapshot.resolved?.root
    const scope = packageScope && root ? allScopes(root).find(item => item.path.length > 0
      && scopedId(item.path.slice(0, -1), item.path.at(-1)!) === packageScope) : undefined
    if (packageScope && !scope) throw new Error('Package scope is not part of this simulation')
    const scopedNode = scope ? scopedId(scope.path, nodeId) : nodeId
    const node = (scope?.workflow ?? state.snapshot.workflow).nodes.find(item => item.id === scopedNode)
    const flowId = packageScope ? state.prefect_children?.[execution?.names[packageScope] ?? packageScope] : state.prefect_flow_run_id
    if (!node || !flowId) throw new Error('No Prefect task run for this node')
    let taskId = state.prefect_tasks?.[execution?.names[scopedNode] ?? scopedNode]
    if (!taskId && !state.prefect_tasks) {
      const response = await fetch(`${this.python.prefectUrl}/task_runs/filter`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_runs: { flow_run_id: { any_: [flowId] }, name: { any_: [node.name] } }, limit: 2 }),
      })
      if (!response.ok) throw new Error('Could not look up the task run in Prefect')
      const candidates = await response.json() as { id: string, flow_run_id: string, name: string }[]
      const matches = candidates.filter(item => item.flow_run_id === flowId && item.name === node.name)
      if (matches.length === 1) taskId = matches[0].id
    }
    if (!taskId) throw new Error('This node has no Prefect task run in the selected simulation')
    return this.prefectTaskUrl(taskId)
  }
  private prefectTaskUrl(taskId: string): string {
    const url = new URL(this.python.prefectUrl)
    url.pathname = url.pathname.replace(/\/api\/?$/, '') + '/runs/task-run/' + encodeURIComponent(taskId)
    return url.href
  }
  private async stopPending(id: string): Promise<boolean> {
    const path = `runs/${id}/stop.json`
    return await this.store.exists(path) && (await this.store.read<{ pending: boolean }>(path)).pending
  }
  async read(id: string): Promise<RunState> {
    if (!await this.store.exists(`runs/${id}/state.json`)) throw Object.assign(new Error('This simulation is no longer in the run history'), { status: 404 })
    const state = await this.store.read<RunState>(`runs/${id}/state.json`)
    state.pending_cancellation = await this.stopPending(id)
    if (['pending', 'running', 'paused'].includes(state.status) && !state.pending_cancellation && !this.active.has(id)) {
      state.status = 'failed'
      state.error = 'The serving backend no longer owns this workflow process. Start a fresh run with Simulate'
      await this.store.write(`runs/${id}/state.json`, state)
    }
    return state
  }
  async start(value: unknown): Promise<RunState> {
    const input = parseWorkflow(value)
    const design = preserveOutputOrder({ ...input, src: workflowSource(input) })
    const logRows = design.ui.log_preview_rows === undefined ? 100 : design.ui.log_preview_rows
    if (!Number.isSafeInteger(logRows) || Number(logRows) < 1) throw new Error('Rows to log must be a positive safe integer')
    const manifestPath = `generated/workflow-builds/${design.id}.json`
    if (!await this.store.exists(manifestPath)) throw new CompilationRequiredError('Workflow compilation is required')
    const build = GeneratedBuildSchema.parse(await this.store.read<GeneratedBuild>(manifestPath))
    let resolved
    try { resolved = await this.generation.packages.resolveWorkflow(design) }
    catch (error) { throw new CompilationRequiredError(error instanceof Error ? error.message : String(error)) }
    if (build.fingerprint !== await this.generation.fingerprint(design, resolved)) throw new CompilationRequiredError('Workflow compilation is outdated')
    const workflow = resolved.root.workflow
    const execution = nameExecution(resolved)
    const health = await fetch(`${this.python.prefectUrl}/health`).catch(error => { throw new Error(`Prefect server is unavailable: ${String(error)}`) })
    if (!health.ok) throw new Error('Prefect server is unavailable')
    const id = randomUUID()
    const used = resolved.definitions
    for (const artifact of build.files) {
      if (!await this.store.exists(`generated/builds/${build.id}/${artifact.path}`) || !await this.store.exists(artifact.path)) throw new CompilationRequiredError(`Generated artifact missing: ${artifact.path}`)
      const source = await this.store.text(`generated/builds/${build.id}/${artifact.path}`)
      if (hash(source) !== artifact.sha256 || hash(await this.store.text(artifact.path)) !== artifact.sha256) throw new CompilationRequiredError(`Generated source changed: ${artifact.path}`)
      await this.store.writeText(`runs/${id}/code/${artifact.path}`, source)
    }
    const state: RunState = { version: 1, id, workflow_id: workflow.id, status: 'pending', created_at: new Date().toISOString(),
      snapshot: { workflow, definitions: used, build, resolved, execution }, node_results: {}, results: {} }
    await this.store.write(`runs/${id}/state.json`, state)
    await this.store.write(`runs/${id}/control.json`, { breakpoints: Object.fromEntries(allScopes(execution.graph.root).flatMap(scope => scope.workflow.nodes.map(node => [node.id, node.breakpoint]))) })
    const child = this.python.start(this.store.resolve(`runs/${id}`), error => {
      this.active.delete(id)
      if (error) void this.store.read<RunState>(`runs/${id}/state.json`).then(async current => {
        if (!await this.stopPending(id) && !['completed', 'failed', 'cancelled'].includes(current.status)) return this.store.write(`runs/${id}/state.json`, { ...current, status: 'failed', error: error.message })
      }).catch(failure => console.error('Could not persist workflow process failure', failure))
    })
    this.active.set(id, child)
    return state
  }
  async shutdown(): Promise<void> {
    for (const [id, child] of this.active) {
      const state = await this.store.read<RunState>(`runs/${id}/state.json`)
      if (['pending', 'running', 'paused'].includes(state.status)) await this.store.write(`runs/${id}/state.json`, { ...state, status: 'failed', error: 'Backend stopped. Start a fresh run with Simulate' })
      child.kill()
    }
  }
  async payload(id: string, nodeId: string, kind: 'inputs' | 'outputs'): Promise<unknown> {
    const run = await this.store.read<RunState>(`runs/${id}/state.json`)
    const root = run.snapshot.execution?.graph.root ?? run.snapshot.resolved?.root
    if (!(root ? allScopes(root).flatMap(scope => scope.workflow.nodes) : run.snapshot.workflow.nodes).some(node => node.id === nodeId)) throw new Error('Task is not part of this run')
    return this.store.read(`runs/${id}/payloads/${nodeId}/${kind}.json`)
  }
  async cancel(id: string): Promise<RunState> {
    const currentState = await this.read(id)
    if (!currentState.pending_cancellation && !['pending', 'running', 'paused'].includes(currentState.status)) return currentState
    const stopPath = `runs/${id}/stop.json`
    await this.store.write(stopPath, { pending: true })
    const child = this.active.get(id)
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise<void>(resolve => {
        child.once('close', () => resolve())
        child.kill()
      })
    }
    const state = await this.store.read<RunState>(`runs/${id}/state.json`)
    const failures: string[] = []
    for (const flowId of [...Object.values(state.prefect_children ?? {}).reverse(), state.prefect_flow_run_id]) {
      if (!flowId) continue
      try {
        const current = await fetch(`${this.python.prefectUrl}/flow_runs/${flowId}`)
        if (!current.ok) throw new Error(await current.text())
        const flow = await current.json() as { state_type: string }
        if (['COMPLETED', 'FAILED', 'CANCELLED', 'CRASHED'].includes(flow.state_type)) continue
        const response = await fetch(`${this.python.prefectUrl}/flow_runs/${flowId}/set_state`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: { type: 'CANCELLED', name: 'Cancelled' }, force: true }),
        })
        if (!response.ok) throw new Error(await response.text())
      } catch (error) { failures.push(`${flowId}: ${error instanceof Error ? error.message : String(error)}`) }
    }
    if (failures.length) throw new Error(`Could not cancel all Prefect flows. Use Stop to retry. ${failures.join('; ')}`)
    if (state.status !== 'completed') state.status = 'cancelled'
    await this.store.write(`runs/${id}/state.json`, state)
    await this.store.write(stopPath, { pending: false })
    return state
  }
  async resume(id: string, control: RunControl): Promise<RunState> {
    const state = await this.read(id)
    if (state.pending_cancellation) throw new Error('Use Stop to finish cancellation before starting another simulation')
    if (state.status !== 'paused' || !state.prefect_flow_run_id) throw new Error('This run is not paused')
    if (!this.active.has(id)) throw new Error('The paused workflow process is no longer running. Start a fresh run')
    const scopes = state.snapshot.resolved ? allScopes(state.snapshot.resolved.root) : []
    const allowed = new Set((scopes.length ? scopes.flatMap(scope => scope.workflow.nodes) : state.snapshot.workflow.nodes).map(node => node.id))
    if (Object.keys(control.breakpoints).some(key => !allowed.has(key))) throw new Error('Breakpoint controls must refer to the original run')
    const warnings: string[] = []
    const packageIds = [...new Set(scopes.flatMap(scope => scope.packageId ? [scope.packageId] : []))]
    for (const packageId of packageIds) {
      const source = await this.generation.packages.read(packageId).catch(error => {
        const name = state.snapshot.definitions.find(definition => definition.id === packageId)?.name ?? packageId
        warnings.push(`Could not refresh ${name} breakpoints: ${error instanceof Error ? error.message : String(error)}`)
        return undefined
      })
      if (!source) continue
      for (const scope of scopes.filter(item => item.packageId === packageId)) {
        for (const node of source.workflow.nodes) {
          const key = scopedId(scope.path, node.id)
          if (allowed.has(key)) control.breakpoints[key] ??= node.breakpoint
        }
      }
    }
    const names = state.snapshot.execution?.names
    const breakpoints = Object.fromEntries(Object.entries(control.breakpoints).map(([key, value]) => [names?.[key] ?? key, value]))
    if (!state.paused_at || breakpoints[state.paused_at] !== false) throw new Error('Release the paused node and save its package before resuming. If the node is unavailable, resume its flow in Prefect or stop the run')
    const previous = await this.store.read<RunControl>(`runs/${id}/control.json`)
    await this.store.write(`runs/${id}/control.json`, { breakpoints: { ...previous.breakpoints, ...breakpoints } })
    const response = await fetch(`${this.python.prefectUrl}/flow_runs/${state.paused_flow_run_id ?? state.prefect_flow_run_id}/resume`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ run_input: null }),
    })
    if (!response.ok) throw new Error(`Could not resume Prefect run: ${await response.text()}`)
    const result = await response.json() as { status?: string, details?: { reason?: string } }
    if (result.status && result.status !== 'ACCEPT') throw new Error(result.details?.reason ?? `Prefect resume returned ${result.status}`)
    return { ...await this.read(id), breakpoint_warnings: warnings }
  }
}
