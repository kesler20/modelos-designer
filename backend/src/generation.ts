import * as fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { buildStructure, canonicalJson, CompilationRequiredError, GeneratedBuild, GenerationRequest, NodeDefinition, NodeDraft,
  NodeProposalSchema, parseDefinition, parseWorkflow, ResolvedWorkflow, Workflow, WorkflowProposalSchema } from '../../shared/dsl.js'
import { hash, WorkspaceAdapter } from './workspace.js'
import { PythonClient } from './python.js'
import { compileWorkflow } from './compiler.js'
import { DatasetUseCase, tabularExtension } from './datasets.js'
import { catalogueDefinition } from '../../shared/canvas.js'
import type { JsonObject } from '../../shared/dsl.js'
import { sourceNamespace } from '../../shared/sourceFolders.js'
import { resolveSourceFolders, validateSourcePath } from './sourceFolders.js'

import { allScopes, PackageUseCase } from './packages.js'

import { UtilityUseCase } from './utilities.js'
import { namedNodeSource, preserveOutputOrder, workflowSource } from '../../shared/naming.js'

export class GenerationUseCase {
  private pendingWorkflow: Promise<unknown> = Promise.resolve()
  readonly packages: PackageUseCase
  readonly utilities: UtilityUseCase
  constructor(readonly store: WorkspaceAdapter, readonly python: PythonClient, readonly datasets = new DatasetUseCase(store, python)) {
    this.utilities = new UtilityUseCase(store, python)
    this.packages = new PackageUseCase(store, async id => {
      await this.inspectNode(id)
      return resolveSourceFolders(store, parseDefinition(await store.read(`nodes/${id}.json`)))
    }, () => this.utilities.refresh())
  }
  private async queue(request: GenerationRequest): Promise<void> {
    const staging = `requests/.staging-${request.id}`
    await this.store.write(`${staging}/request.json`, request)
    await fs.rename(this.store.resolve(staging), this.store.resolve(`requests/${request.id}`))
  }
  async definitions(): Promise<NodeDefinition[]> {
    const utilities = await this.utilities.refresh()
    const utilityIds = new Set(utilities.identities.map(item => item.id))
    const canonical = await Promise.all((await this.store.list<NodeDefinition>('nodes'))
      .filter(node => !utilityIds.has(node.id)).map(value => resolveSourceFolders(this.store, parseDefinition(value))))
    return [...canonical, ...utilities.definitions]
  }
  async stageDataset(draft: NodeDraft, file: { name: string, content: string, encoding?: 'base64', path?: string }): Promise<{ id: string, node: JsonObject }> {
    if (file.path && (await this.definitions()).some(node => (node.dataset?.src ?? node.src.split(':')[0]) === file.path)) throw new Error('Source is already registered. Inspect its existing definition instead')
    return this.datasets.stage(draft, file)
  }
  async approveDataset(id: string): Promise<JsonObject> { return this.datasets.approve(id) }
  async syncNodes(ids: string[]): Promise<{ nodes: JsonObject[], errors: { id: string, error: string }[] }> {
    const nodes: JsonObject[] = []
    const errors: { id: string, error: string }[] = []
    for (const id of new Set(ids)) {
      try { nodes.push(await this.inspectNode(id)) }
      catch (error) { errors.push({ id, error: error instanceof Error ? error.message : String(error) }) }
    }
    return { nodes, errors }
  }
  async inspectNode(id: string): Promise<JsonObject> {
    const utilities = await this.utilities.refresh()
    const identity = utilities.identities.find(item => item.id === id)
    if (identity) {
      const definition = utilities.definitions.find(item => item.id === id)
      if (!definition) throw new Error(`Utility ${identity.name} is unavailable. ${utilities.errors[identity.name] ?? utilities.errors.ModelOSUtilities ?? 'Check the configured utility file.'}`)
      return catalogueDefinition(definition)
    }
    if (await this.store.exists(`nodes/${id}.json`)) {
      const definition = await resolveSourceFolders(this.store, parseDefinition(await this.store.read(`nodes/${id}.json`)))
      if (definition.category === 'package') return catalogueDefinition(await this.packages.inspect(id))
      if (definition.dataset) return catalogueDefinition(await this.datasets.refresh(definition))
      const filename = definition.src.split(':')[0]
      const source = await this.store.text(filename)
      await this.python.check(this.store.resolve(filename))
      const contract = JSON.parse((await this.python.inspect(this.store.resolve(filename))).trim())
      if (source !== await this.store.text(filename)) throw new Error('Source changed during inspection. Add the node again')
      const digest = hash(source)
      const baseline = definition.source_review_baseline ?? definition.source_sha256
      const refreshed = parseDefinition({ ...definition, ...contract, src: `${filename}:main`, source_sha256: digest,
        ...(baseline && baseline !== digest ? { source_review_baseline: baseline } : {}) })
      await this.store.write(`nodes/${id}.json`, refreshed)
      return catalogueDefinition(refreshed)
    }
    const legacy = await this.store.read<JsonObject>(`legacy/node_registry/${id}.json`)
    if (legacy.node_type === 'Package') throw new Error('Republish the legacy package with explicit input and output selections before execution')
    const reference = String(legacy.src)
    if (tabularExtension.test(reference)) return catalogueDefinition(await this.datasets.adopt({ ...legacy, id, name: String(legacy.name), src: reference, namespace: String(legacy.namespace ?? '') }))
    const source = await this.store.exists(reference) ? await this.store.text(reference) : await this.python.legacySource(reference, false)
    if (!/\.py(?::main|:execute)?$/i.test(reference)) throw new Error('Source inspection supports typed Python main() modules and supported tabular data sources')
    const filename = namedNodeSource(legacy.name as string)
    if (await this.store.exists(filename)) throw new Error(`Rename "${legacy.name}" before importing it. The generated source filename is already in use.`)
    await this.store.writeText(filename, source)
    await this.python.check(this.store.resolve(filename))
    const contract = JSON.parse((await this.python.inspect(this.store.resolve(filename))).trim())
    const category = String(legacy.node_type).toLowerCase()
    const definition = parseDefinition({ version: 1, id, name: legacy.name, namespace: sourceNamespace(filename), category: category === 'connector' ? 'connector' : category === 'dataset' ? 'dataset' : 'transformation', prompt: '', ...contract, src: `${filename}:main`, source_sha256: hash(source) })
    await this.store.write(`nodes/${id}.json`, definition)
    return catalogueDefinition(definition)
  }
  async sourceStatus(): Promise<Record<string, { changed: boolean, revision?: string, baseline?: string }>> {
    const entries = await Promise.all((await this.store.list<unknown>('nodes')).map(async value => {
      const saved = parseDefinition(value)
      const baseline = saved.source_review_baseline ?? saved.source_sha256
      try {
        const definition = await resolveSourceFolders(this.store, saved)
        const filename = definition.src.split(':')[0]
        const revision = await this.store.exists(filename) ? hash(await this.store.bytes(filename)) : undefined
        const changed = definition.src !== saved.src || definition.dataset?.src !== saved.dataset?.src || !revision || !!definition.source_sha256 && revision !== definition.source_sha256
          || !!definition.dataset && (!await this.store.exists(definition.dataset.src) || hash(await this.store.bytes(definition.dataset.src)) !== definition.dataset.sha256)
        return [definition.id, { changed, revision, baseline }] as const
      } catch {
        return [saved.id, { changed: true, baseline }] as const
      }
    }))
    const registered = new Set(entries.map(([id]) => id))
    const legacy = await this.store.list<{ id: string, src: string }>('legacy/node_registry')
    const legacyEntries = await Promise.all(legacy.filter(node => !registered.has(node.id) && /\.py(?::(?:main|execute))?$/i.test(node.src))
      .map(async node => {
        try {
          const filename = node.src.split(':')[0]
          const bytes = await this.store.exists(filename) ? await this.store.bytes(filename)
            : await fs.readFile(this.python.legacySourcePath(node.src))
          return [node.id, { changed: false, revision: hash(bytes) }] as const
        } catch {
          return [node.id, { changed: true }] as const
        }
      }))
    return Object.fromEntries([...entries, ...legacyEntries, ...await this.utilities.sourceStatus()])
  }
  async importNode(draft: NodeDraft, file: { name: string, content: string, path?: string }): Promise<GenerationRequest> {
    if (!file.name.endsWith('.py')) throw new Error('Select a Python file exposing a typed main() function')
    if (file.path && (await this.definitions()).some(node => (node.dataset?.src ?? node.src.split(':')[0]) === file.path)) throw new Error('Source is already registered. Inspect its existing definition instead')
    const id = randomUUID()
    const source = validateSourcePath(this.store, file.path ?? namedNodeSource(draft.name))
    if (!file.path && await this.store.exists(source)) throw new Error(`Rename "${draft.name}". The generated source filename is already in use.`)
    const request: GenerationRequest = { version: 1, id, kind: 'node', status: 'generating', created_at: new Date().toISOString(),
      source_path: source, source_existing: !!file.path && await this.store.exists(source), draft: { ...draft, namespace: sourceNamespace(source), prompt: draft.prompt || `Import ${file.name}` } }
    await this.queue(request)
    try {
      const staged = `requests/${id}/staging/${source}`
      await this.store.writeText(staged, file.content)
      await this.python.check(this.store.resolve(staged))
      const contract = JSON.parse((await this.python.inspect(this.store.resolve(staged))).trim())
      return await this.submit(id, { definition: { version: 1, id, ...request.draft, ...contract, src: `${source}:main`, source_sha256: hash(file.content) }, files: [{ path: source, content: file.content }] })
    } catch (error) { await this.fail(id, error); throw error }
  }
  async source(reference: string): Promise<{ filename: string, mime_type: string, content: string }> {
    const definition = (await this.definitions()).find(node => node.src === reference)
    const legacy = definition ? undefined : (await this.store.list<{ src: string }>('legacy/node_registry')).find(node => node.src === reference)
    if (!definition && !legacy) throw new Error('Node source is not in the workspace catalogue')
    return { filename: reference.split(':')[0].split('/').at(-1)!, mime_type: reference.includes('.py') ? 'text/x-python' : 'text/plain',
      content: definition || await this.store.exists(reference.split(':')[0]) ? await this.store.text(reference.split(':')[0]) : await this.python.legacySource(reference, false) }
  }
  async fingerprint(workflow: Workflow, resolved?: ResolvedWorkflow): Promise<string> {
    const tree = resolved ?? await this.packages.resolveWorkflow(workflow)
    const hashes: Record<string, string> = {}
    for (const definition of tree.definitions) {
      if (definition.category === 'package') { hashes[definition.id] = 'package'; continue }
      const source = definition.src.split(':')[0]
      if (!await this.store.exists(source)) throw new CompilationRequiredError(`${definition.name} source is missing`)
      const digest = hash(await this.store.text(source))
      if (definition.dataset && (!await this.store.exists(definition.dataset.src) || hash(await this.store.bytes(definition.dataset.src)) !== definition.dataset.sha256)) throw new CompilationRequiredError(`${definition.name} dataset changed after inspection`)
      if (definition.source_sha256 && digest !== definition.source_sha256) throw new CompilationRequiredError(`${definition.name} source changed after inspection`)
      hashes[definition.id] = digest
    }
    return hash(canonicalJson({ python: compileWorkflow(tree).files[0].content, scopes: allScopes(tree.root).map(scope => ({
      graph: buildStructure(scope.workflow, tree.definitions, hashes), inputs: scope.inputs, outputs: scope.outputs,
    })) }))
  }
  async requestNode(draft: NodeDraft): Promise<GenerationRequest> {
    if (!draft.name?.trim() || !draft.prompt?.trim()) throw new Error('A node name and generation prompt are required')
    const request: GenerationRequest = { version: 1, id: randomUUID(), kind: 'node', status: 'queued',
      created_at: new Date().toISOString(), draft: { ...draft, namespace: '' } }
    await this.queue(request)
    return request
  }
  requestWorkflow(value: unknown): Promise<GenerationRequest> {
    const result = this.pendingWorkflow.then(() => this.compileAndSaveWorkflow(value))
    this.pendingWorkflow = result.then(() => undefined, () => undefined)
    return result
  }

  private async compileAndSaveWorkflow(value: unknown): Promise<GenerationRequest> {
    const design = parseWorkflow(value)
    const workflow = preserveOutputOrder({ ...design, src: workflowSource(design) })
    const designs = await this.store.list<Workflow>('workflows')
    const collision = designs.find(other => other.id !== workflow.id && workflowSource(other).toLowerCase() === workflow.src.toLowerCase())
    if (collision) throw new Error(`Rename "${workflow.name}" or "${collision.name}". Both use the same workflow filename.`)
    const resolved = await this.packages.resolveWorkflow(workflow, true)
    const fingerprint = await this.fingerprint(workflow, resolved)
    await this.store.write(`workflows/${workflow.id}.json`, workflow)
    const request: GenerationRequest = { version: 1, id: randomUUID(), kind: 'workflow', status: 'queued',
      created_at: new Date().toISOString(), workflow, definitions: resolved.definitions, resolved, fingerprint }
    await this.queue(request)
    try {
      const compiled = await this.submit(request.id, compileWorkflow(resolved), true)
      await this.packages.refreshCatalogue(resolved)
      return compiled
    }
    catch (error) { await this.fail(request.id, error); throw error }
  }
  async claim(id: string): Promise<GenerationRequest> {
    const request = await this.store.read<GenerationRequest>(`requests/${id}/request.json`)
    if (request.kind !== 'node') throw new Error('Workflow compilation is not an agent request')
    if (request.status !== 'queued') throw Object.assign(new Error('Request is not queued'), { code: 'ECLAIMED' })
    const claim = await fs.open(this.store.resolve(`requests/${id}/claim.lock`), 'wx')
    await claim.writeFile(JSON.stringify({ pid: process.pid, created_at: new Date().toISOString() }), 'utf8')
    await claim.close()
    request.status = 'generating'
    await this.store.write(`requests/${id}/request.json`, request)
    return request
  }
  async fail(id: string, error: unknown): Promise<void> {
    const request = await this.store.read<GenerationRequest>(`requests/${id}/request.json`)
    await this.store.write(`requests/${id}/request.json`, { ...request, status: 'failed', error: error instanceof Error ? error.message : String(error) })
  }
  async submit(id: string, value: unknown, compiled = false): Promise<GenerationRequest> {
    const request = await this.store.read<GenerationRequest>(`requests/${id}/request.json`)
    if (!['queued', 'generating'].includes(request.status)) throw new Error('Request does not accept a proposal in its current state')
    if (request.kind === 'workflow' && !compiled) throw new Error('Workflow code must come from the deterministic compiler')
    try {
      const proposal = request.kind === 'node' ? NodeProposalSchema.parse(value) : WorkflowProposalSchema.parse(value)
      if (proposal.files.length !== 1) throw new Error('A v1 proposal must contain one self-contained Python module')
      const paths = new Set<string>()
      for (const file of proposal.files) {
        this.store.resolve(file.path)
        if (!(file.path.startsWith('generated/') || request.kind === 'node' && file.path.startsWith('sources/')) || !file.path.endsWith('.py') || file.path.includes('\\')
          || file.path.split('/').some(part => ['', '.', '..'].includes(part))) throw new Error('Use normalized Python paths below generated/, or sources/ for registered nodes')
        if (paths.has(file.path)) throw new Error('Proposal contains duplicate source files')
        paths.add(file.path)
        await this.store.writeText(`requests/${id}/staging/${file.path}`, file.content)
        await this.python.check(this.store.resolve(`requests/${id}/staging/${file.path}`), request.kind, !request.source_path)
      }
      const entrypoint = 'definition' in proposal ? parseDefinition(proposal.definition).src : proposal.entrypoint
      const [source, symbol, ...extra] = entrypoint.split(':')
      if (symbol !== (request.kind === 'node' ? 'main' : 'execute') || extra.length || !paths.has(source)) throw new Error('The declared entrypoint must be present in the proposal files')
      if (request.kind === 'workflow' && entrypoint !== request.workflow!.src) throw new Error('Workflow entrypoint must match the configured script path')
      if ('definition' in proposal) {
        const inspected = JSON.parse((await this.python.inspect(this.store.resolve(`requests/${id}/staging/${source}`))).trim())
        for (const field of ['inputs', 'config', 'defaults', 'outputs', 'call_style', 'return_style'] as const) {
          if (canonicalJson(inspected[field]) !== canonicalJson(proposal.definition[field])) throw new Error(`Declared ${field} differs from main() signature`)
        }
        const existing = await this.definitions()
        if (existing.some(definition => definition.id === proposal.definition.id)) throw new Error('A new node must have a new definition ID')
        if (source !== (request.source_path ?? namedNodeSource(request.draft!.name))) throw new Error('Node source must match its registered source path')
        if (!request.source_path && await this.store.exists(source)) throw new Error(`Rename "${request.draft!.name}". The generated source filename is already in use.`)
        if (proposal.definition.name !== request.draft!.name || proposal.definition.namespace !== request.draft!.namespace
          || proposal.definition.prompt !== request.draft!.prompt || proposal.definition.category !== request.draft!.category) {
          throw new Error('The proposal must preserve the requested name, namespace, category and prompt')
        }
      }
      request.proposal = proposal
      request.status = request.kind === 'node' ? 'review' : 'ready'
      if (request.kind === 'workflow') {
        if ('definition' in proposal) throw new Error('A workflow request requires a workflow proposal')
        parseWorkflow(request.workflow, request.definitions, { interfaces: request.resolved!.root.interfaces })
        if ((await this.definitions()).some(definition => proposal.files.some(file => file.path === definition.src.split(':')[0]))) throw new Error('A workflow script cannot overwrite node source')
        const current = await this.store.read<Workflow>(`workflows/${request.workflow!.id}.json`)
        if (await this.fingerprint(current) !== request.fingerprint) throw new Error('Workflow changed during generation. Generate it again')
        const buildRoot = `generated/builds/${request.id}`
        const sourcePaths = new Set(request.definitions!.filter(item => item.category !== 'package').map(definition => definition.src.split(':')[0]))
        for (const sourcePath of sourcePaths) {
          const content = await this.store.text(sourcePath)
          const definition = request.definitions!.find(item => item.src.split(':')[0] === sourcePath)!
          if (definition.source_sha256 && hash(content) !== definition.source_sha256)
            throw new Error(`${definition.name} source changed during compilation. Generate again.`)
          await this.store.writeText(`${buildRoot}/${sourcePath}`, content)
        }
        for (const file of proposal.files) {
          await this.store.writeText(`${buildRoot}/${file.path}`, file.content)
          await this.store.writeText(file.path, file.content)
        }
        const artifacts = [...new Set([...proposal.files.map(file => file.path), ...sourcePaths])]
        const build: GeneratedBuild = { version: 1, id: request.id, workflow_id: request.workflow!.id,
          fingerprint: request.fingerprint!, entrypoint, interfaces: proposal.interfaces, created_at: new Date().toISOString(),
          files: await Promise.all(artifacts.map(async file => ({ path: file, sha256: hash(await this.store.text(`${buildRoot}/${file}`)) }))) }
        await this.store.write(`${buildRoot}/build.json`, build)
        await this.store.write(`generated/workflow-builds/${build.workflow_id}.json`, build)
      }
      await this.store.write(`requests/${id}/request.json`, request)
      return request
    } catch (error) { await this.fail(id, error); throw error }
  }
  async approve(id: string): Promise<NodeDefinition> {
    const request = await this.store.read<GenerationRequest>(`requests/${id}/request.json`)
    if (!['review', 'ready'].includes(request.status) || !request.proposal || !('definition' in request.proposal)) throw new Error('No node proposal is awaiting approval')
    const definition = parseDefinition({ ...request.proposal.definition, namespace: sourceNamespace(request.proposal.definition.src), source_sha256: hash(request.proposal.files[0].content) })
    if (await this.store.exists(`nodes/${definition.id}.json`)) {
      const current = await this.store.read<NodeDefinition>(`nodes/${definition.id}.json`)
      if (canonicalJson(current) !== canonicalJson(definition)) throw new Error('Definition ID already exists')
      for (const file of request.proposal.files) {
        if (await this.store.text(file.path) !== file.content) throw new Error('Previously approved source no longer matches the proposal')
      }
      request.status = 'ready'
      await this.store.write(`requests/${id}/request.json`, request)
      return definition
    }
    for (const file of request.proposal.files) {
      if (request.source_existing && !await this.store.exists(file.path)) throw new Error(`Source moved or was removed after staging: ${file.path}`)
      if (await this.store.exists(file.path) && await this.store.text(file.path) !== file.content) throw new Error(`Source changed after staging: ${file.path}`)
    }
    for (const file of request.proposal.files) if (!await this.store.exists(file.path)) await this.store.writeText(file.path, file.content)
    await this.store.write(`nodes/${definition.id}.json`, definition)
    request.status = 'ready'
    await this.store.write(`requests/${id}/request.json`, request)
    return definition
  }
}
