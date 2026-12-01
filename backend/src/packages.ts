import { randomUUID } from 'node:crypto'
import { catalogueDefinition, workflowToCanvas } from '../../shared/canvas.js'
import { canonicalJson, JsonObject, JsonValue, NodeDefinition, PackageDraft, PackageDraftSchema, PackagePublication, PackageSource, PackageSourceSchema, parseDefinition, parseWorkflow, ResolvedScope, ResolvedWorkflow, Shape, Workflow, WorkflowInstance } from '../../shared/dsl.js'
import { sourceNamespace } from '../../shared/sourceFolders.js'
import { effectiveInterface } from './compiler.js'
import { resolveSourceFolders } from './sourceFolders.js'
import { hash, WorkspaceAdapter } from './workspace.js'
import { displayPort, namedWorkflowSource, orderedOutputEdges, preserveOutputOrder, requireName } from '../../shared/naming.js'

export function scopedId(path: string[], id: string): string {
  return path.length ? 'scope-' + hash(canonicalJson([...path, id])) : id
}

export function ports(node: WorkflowInstance, scope: ResolvedScope): Record<string, Shape> {
  if (node.kind === 'variable') return { [node.port]: node.schema }
  if (node.kind === 'variables') return node.schemas
  if (node.kind === 'output') {
    const columns = orderedOutputEdges(scope.workflow, node.id).map(edge => {
      const producer = scope.workflow.nodes.find(item => item.id === edge.from.node)
      return [String(edge.ui.result_label), producer ? ports(producer, scope)[edge.from.port] : undefined] as const
    })
    if (!columns.length || columns.some(([, shape]) => shape === undefined)) return {}
    const shape = columns.length === 1 ? columns[0][1]! : Object.fromEntries(columns) as Shape
    return { [node.port]: shape }
  }
  return scope.interfaces[node.id]?.outputs ?? {}
}

function asObject(value: JsonValue | undefined): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function sourcePortLabel(scope: ResolvedScope, node: WorkflowInstance, port: string): string {
  if (node.kind === 'output') return node.name
  const data = asObject(node.ui.data)
  const alias = asObject(asObject(data.display_names).outputs)[port]
  if (typeof alias === 'string' && alias.trim()) return alias
  const child = scope.children[node.id]
  const binding = child?.outputs[port]
  const producer = binding && child.workflow.nodes.find(item => item.id === binding.node)
  return producer ? sourcePortLabel(child, producer, binding.port) : port
}

export function allScopes(scope: ResolvedScope): ResolvedScope[] {
  return [scope, ...Object.values(scope.children).flatMap(allScopes)]
}

export class PackageUseCase {
  private pendingMutation: Promise<void> = Promise.resolve()
  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pendingMutation.then(operation)
    this.pendingMutation = result.then(() => undefined, () => undefined)
    return result
  }

  constructor(readonly store: WorkspaceAdapter, readonly inspectLeaf: (id: string) => Promise<NodeDefinition>,
    readonly loadUtilities?: () => Promise<{ definitions: NodeDefinition[], identities: { id: string, name: string }[], errors: Record<string, string> }>) {}

  async read(id: string): Promise<PackageSource> {
    const definition = await resolveSourceFolders(this.store, parseDefinition(await this.store.read(`nodes/${id}.json`)))
    if (definition.category !== 'package') throw new Error('This definition is not an executable package')
    const source = PackageSourceSchema.parse(await this.store.read(definition.src))
    if (source.id !== id) throw new Error('Package source ID does not match the registry')
    return source
  }

  async resolveWorkflow(workflow: Workflow, refresh = false, proposed?: PackageSource): Promise<ResolvedWorkflow> {
    const definitions = new Map<string, NodeDefinition>()
    const utilities = await this.loadUtilities?.()
    const utilityDefinitions = new Map(utilities?.definitions.map(item => [item.id, item]))
    const utilityNames = new Map(utilities?.identities.map(item => [item.id, item.name]))
    const sources = new Map<string, PackageSource>()
    const visit = async (design: Workflow, path: string[], ancestors: string[], source?: PackageSource): Promise<ResolvedScope> => {
      const children: ResolvedScope['children'] = Object.create(null)
      const local = new Map<string, NodeDefinition>()
      for (const node of [...design.nodes].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
        if (node.kind !== 'node') continue
        const id = node.definition_id
        let definition = definitions.get(id) ?? utilityDefinitions.get(id)
        const utilityName = utilityNames.get(id)
        if (utilityName && !definition) throw new Error(`${design.name} / ${node.name}: utility ${utilityName} is unavailable. ${utilities?.errors[utilityName] ?? utilities?.errors.ModelOSUtilities ?? 'Check the configured utility file.'}`)
        if (!definition && await this.store.exists(`nodes/${id}.json`)) definition = await resolveSourceFolders(this.store, parseDefinition(await this.store.read(`nodes/${id}.json`)))
        if (ancestors.includes(id)) throw new Error(`${[design.name, node.name].join(' / ')}: recursive package reference`)
        if (definition?.category === 'package' || proposed?.id === id) {
          const child = sources.get(id) ?? (proposed?.id === id ? proposed : await this.read(id))
          sources.set(id, child)
          try {
            const resolved = await visit(child.workflow, [...path, node.id], [...ancestors, id], child)
            children[scopedId(path, node.id)] = resolved
            definition = this.definition(child, resolved, definition?.src ?? `sources/${id}.package.json`)
          } catch (error) { throw new Error(`${node.name}: ${error instanceof Error ? error.message : String(error)}`) }
        } else if (!definitions.has(id) && definition?.category !== 'utility') {
          const data = node.ui.data
          if (!definition && ((data && typeof data === 'object' && !Array.isArray(data) && data.node_type === 'Package')
            || (await this.store.list<JsonObject>('legacy/Package')).some(item => item.id === id))) {
            throw new Error(`${node.name}: republish the legacy package with explicit input and output selections before execution`)
          }
          if (refresh) definition = await this.inspectLeaf(id)
          if (!definition) throw new Error(`${node.name}: missing node definition. Republish legacy packages before execution`)
        }
        definitions.set(id, definition!)
        local.set(id, definition!)
      }
      const interfaces: ResolvedScope['interfaces'] = Object.fromEntries(design.nodes.flatMap(node =>
        node.kind === 'node' ? [[node.id, effectiveInterface(node, local.get(node.definition_id)!)]] : []))
      parseWorkflow(design, [...local.values()], { interfaces })
      const qualify = (id: string) => scopedId(path, id)
      const outputNames = new Set(design.nodes.filter(node => node.kind === 'output').map(node => node.id))
      const ordered = preserveOutputOrder(design)
      const bind = (bindings: PackageSource['inputs'] = {}) => Object.fromEntries(Object.entries(bindings).map(([key, value]) => [key, { ...value, node: qualify(value.node) }]))
      return {
        path, ...(source ? { packageId: source.id, sourceDigest: hash(canonicalJson(source)) } : {}), children, inputs: bind(source?.inputs), outputs: bind(source?.outputs),
        interfaces: Object.fromEntries(Object.entries(interfaces).map(([id, shape]) => [qualify(id), shape])),
        workflow: { ...design, nodes: design.nodes.map(node => ({ ...node, id: qualify(node.id) })),
          edges: ordered.edges.map(edge => {
            const producer = design.nodes.find(node => node.id === edge.from.node)!
            const definition = producer.kind === 'node' ? local.get(producer.definition_id) : undefined
            const fallback = definition?.package_labels?.outputs[edge.from.port] ?? edge.from.port
            const resultLabel = producer.name + '.' + displayPort(producer, edge.from.port, 'outputs', fallback)
            return { ...edge, from: { ...edge.from, node: qualify(edge.from.node) }, to: { ...edge.to, node: qualify(edge.to.node) },
              ui: outputNames.has(edge.to.node) ? { ...edge.ui, result_label: resultLabel } : edge.ui }
          }) },
      }
    }
    return { root: await visit(workflow, [], proposed ? [proposed.id] : []), definitions: [...definitions.values()] }
  }

  definition(source: PackageSource, scope: ResolvedScope, src: string): NodeDefinition {
    const bindings = (direction: 'inputs' | 'outputs') => {
      const fieldsByKey = Object.entries(scope[direction]).map(([key, binding]) => {
        const node = scope.workflow.nodes.find(item => item.id === binding.node)
        const fields = node && ports(node, scope)
        if (!node || (direction === 'inputs' && node.kind === 'output') || !fields || !Object.hasOwn(fields, binding.port))
          throw new Error(`${source.name}: ${node?.name ?? 'A missing node'} has an invalid package ${direction} binding`)
        if (direction === 'inputs' && (scope.workflow.edges.some(edge => edge.to.node === node.id) || Object.keys(scope.interfaces[node.id]?.inputs ?? {}).length))
          throw new Error(`${node.name} is no longer a source node`)
        return { key, shape: fields[binding.port], label: sourcePortLabel(scope, node, binding.port), nodeName: node.name }
      })
      const counts = new Map<string, number>()
      for (const { label } of fieldsByKey) counts.set(label, (counts.get(label) ?? 0) + 1)
      return Object.fromEntries(fieldsByKey.map(({ key, shape, label, nodeName }) =>
        [key, { shape, label: counts.get(label) === 1 ? label : `${nodeName}.${label}` }]))
    }
    const inputs = bindings('inputs'), outputs = bindings('outputs')
    if (!Object.keys(outputs).length) throw new Error('Select at least one output node')
    for (const nodeId of new Set(Object.values(scope.inputs).map(binding => binding.node))) {
      const node = scope.workflow.nodes.find(item => item.id === nodeId)!
      const selected = new Set(Object.values(scope.inputs).filter(binding => binding.node === nodeId).map(binding => binding.port))
      if (Object.keys(ports(node, scope)).some(port => !selected.has(port)))
        throw new Error(`${node.name} gained an output port. Save the package to refresh its input bindings`)
    }
    const shapes = (fields: typeof inputs) => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.shape]))
    const labels = (fields: typeof inputs) => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.label]))
    return parseDefinition({ version: 1, id: source.id, name: source.name, category: 'package', namespace: sourceNamespace(src), prompt: '', src,
      inputs: shapes(inputs), outputs: shapes(outputs), config: {}, defaults: {}, package_labels: { inputs: labels(inputs), outputs: labels(outputs) } })
  }

  private async prepare(id: string, value: PackageDraft, src: string, legacyOutputs = false): Promise<{ source: PackageSource, definition: NodeDefinition, resolved: ResolvedWorkflow }> {
    const draft = PackageDraftSchema.parse(value)
    const workflow = preserveOutputOrder({ ...draft.workflow, id, name: draft.name, src: namedWorkflowSource(draft.name) })
    const candidate: PackageSource = { ...draft, workflow, id, version: 1, inputs: {}, outputs: {} }
    const resolved = await this.resolveWorkflow(workflow, true, candidate)
    const select = (ids: string[], input: boolean) => Object.fromEntries([...new Set(ids)].sort().flatMap(nodeId => {
      const node = workflow.nodes.find(item => item.id === nodeId)
      if (!node || (input && node.kind === 'output')) throw new Error('Select a source node for the package input')
      if (!input && !legacyOutputs && node.kind !== 'output') throw new Error('Select an Output card for the package output')
      const fields = ports(node, resolved.root)
      if (!Object.keys(fields).length) throw new Error(`${node.name} has no output ports`)
      if (input && (workflow.edges.some(edge => edge.to.node === nodeId) || Object.keys(resolved.root.interfaces[nodeId]?.inputs ?? {}).length))
        throw new Error(`${node.name} has input ports and cannot be an exposed source`)
      return Object.keys(fields).sort().map(port => [
        'port-' + hash(canonicalJson(node.kind === 'output' ? ['collector', nodeId] : [nodeId, port])),
        { node: nodeId, port },
      ])
    }))
    const source = { ...candidate, inputs: select(draft.inputNodeIds, true), outputs: select(draft.outputNodeIds, false) }
    const definition = this.definition(source, { ...resolved.root, inputs: source.inputs, outputs: source.outputs }, src)
    return { source, definition, resolved }
  }

  publish(draft: PackageDraft): Promise<PackagePublication> {
    return this.mutate(() => this.publishCanvas(draft))
  }

  private async publishCanvas(draft: PackageDraft): Promise<PackagePublication> {
    const id = randomUUID()
    const filename = `sources/${requireName(draft.name, 'the package library')}.package.json`
    if (await this.store.exists(filename)) throw new Error(`Rename "${draft.name}". Its package filename is already in use.`)
    const { source, definition, resolved } = await this.prepare(id, draft, filename)
    const original = draft.workflow
    const outer = original.nodes.filter(node => source.inputNodeIds.includes(node.id) || node.kind === 'output')
    const cardId = randomUUID()
    const data = { ...catalogueDefinition(definition), id: cardId, definition_id: id }
    const card: WorkflowInstance = { kind: 'node', id: cardId, name: source.name, breakpoint: false, definition_id: id, config: {},
      ui: { id: cardId, type: 'systemCard', position: { x: 440, y: 160 }, data } }
    const edges: Workflow['edges'] = original.edges.filter(edge =>
      source.inputNodeIds.includes(edge.from.node) && !source.outputNodeIds.includes(edge.to.node)
      && outer.some(node => node.kind === 'output' && node.id === edge.to.node),
    )
    for (const [port, binding] of Object.entries(source.outputs)) {
      edges.push({ id: randomUUID(), from: { node: cardId, port }, to: binding, ui: {} })
    }
    for (const [port, binding] of Object.entries(source.inputs)) edges.push({ id: randomUUID(), from: binding, to: { node: cardId, port }, ui: {} })
    const retainedCollectors = new Set(edges.map(edge => edge.to.node))
    const collapsed = { ...original, nodes: [...outer.filter(node => node.kind !== 'output' || retainedCollectors.has(node.id)), card], edges }
    parseWorkflow(collapsed, [...resolved.definitions, definition], {
      interfaces: Object.fromEntries(outer.flatMap(node => resolved.root.interfaces[node.id] ? [[node.id, resolved.root.interfaces[node.id]]] : [])),
    })
    await this.store.write(definition.src, source)
    await this.store.write(`nodes/${id}.json`, definition)
    return { definition, source, canvas: { ...workflowToCanvas(collapsed), workflow_id: collapsed.id, workflow_script: collapsed.src } }
  }

  inspect(id: string): Promise<NodeDefinition> {
    return this.mutate(() => this.inspectPackage(id))
  }

  private async inspectPackage(id: string): Promise<NodeDefinition> {
    const { src } = await resolveSourceFolders(this.store, parseDefinition(await this.store.read(`nodes/${id}.json`)))
    const source = await this.read(id)
    const resolved = await this.resolveWorkflow(source.workflow, true, source)
    const updated = this.definition(source, { ...resolved.root, inputs: source.inputs, outputs: source.outputs }, src)
    for (const child of resolved.definitions.filter(item => item.category === 'package')) await this.store.write(`nodes/${child.id}.json`, child)
    await this.store.write(`nodes/${id}.json`, updated)
    return updated
  }

  refreshCatalogue(resolved: ResolvedWorkflow): Promise<void> {
    return this.mutate(async () => {
      const digests = new Map(allScopes(resolved.root).map(scope => [scope.packageId, scope.sourceDigest]))
      for (const definition of resolved.definitions.filter(item => item.category === 'package')) {
        const current = await this.read(definition.id)
        const location = await this.store.sourceLocation(definition.src)
        if (location === definition.src && hash(canonicalJson(current)) === digests.get(definition.id))
          await this.store.write(`nodes/${definition.id}.json`, definition)
      }
    })
  }

  update(id: string, draft: PackageDraft): Promise<PackageSource> {
    return this.mutate(() => this.updatePackage(id, draft))
  }

  private async updatePackage(id: string, draft: PackageDraft): Promise<PackageSource> {
    const current = await resolveSourceFolders(this.store, parseDefinition(await this.store.read(`nodes/${id}.json`)))
    if (current.category !== 'package') throw new Error('This definition is not an executable package')
    const previous = await this.read(id)
    const legacyOutputs = !previous.workflow.nodes.some(node => node.kind === 'output')
      && !draft.workflow.nodes.some(node => node.kind === 'output')
    const { source, definition } = await this.prepare(id, { ...draft, description: draft.description ?? previous.description }, current.src, legacyOutputs)
    await this.store.write(definition.src, source)
    await this.store.write(`nodes/${id}.json`, definition)
    return source
  }
}
