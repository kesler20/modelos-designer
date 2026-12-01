import type { NodeDefinition, ResolvedScope, ResolvedWorkflow, WorkflowInstance } from '../../shared/dsl.js'
import { displayPort, orderedOutputEdges, requireName, uniqueNames } from '../../shared/naming.js'

type Direction = 'inputs' | 'outputs'
type PortNames = Record<Direction, Record<string, string>>

/** Project the stable DSL identities into names before emitting or running Python. */
export function nameExecution(design: ResolvedWorkflow) {
  const verifyFlowName = (name: string) => {
    if (/[/%&<>]/.test(name)) throw new Error(`Rename "${name}". Prefect flow names cannot contain /, %, &, < or >.`)
  }
  verifyFlowName(design.root.workflow.name)
  const source = new Map(design.definitions.map(definition => [definition.id, definition]))
  const definitions = new Map<string, NodeDefinition>()
  const names: Record<string, string> = Object.create(null)
  const leafNames = new Map<string, string>()
  const leafOwners = new Map<string, NodeDefinition>()
  for (const definition of design.definitions) {
    if (definition.category === 'package') continue
    const namespace = definition.namespace.split('/').filter(Boolean).map(name => requireName(name, 'the node namespace'))
    const key = ['node', ...namespace, requireName(definition.name, 'the node registry')].join('.')
    const previous = leafOwners.get(key)
    if (previous) throw new Error(`Rename "${previous.name}" or "${definition.name}" in the node registry. Both use "${key}".`)
    leafOwners.set(key, definition)
    leafNames.set(definition.id, key)
    definitions.set(key, { ...definition, id: key })
  }

  function visit(scope: ResolvedScope, path: string[], ownerPorts?: PortNames): ResolvedScope {
    const nodes = scope.workflow.nodes
    const context = [design.root.workflow.name, ...path].join(' / ')
    uniqueNames(nodes.map(node => node.name), context)
    const originals = new Map(nodes.map(node => [node.id, node]))
    const aliases = new Map<string, PortNames>()
    for (const node of nodes) {
      names[node.id] = [...path, requireName(node.name, context)].join('.')
      if (node.kind !== 'node') continue
      const definition = source.get(node.definition_id)!
      if (definition.category !== 'package') continue
      verifyFlowName(node.name)
      const namesForDirection = (direction: Direction) => {
        const labels = Object.fromEntries(Object.keys(definition[direction]).map(port => {
          const fallback = definition.package_labels?.[direction]?.[port]
          if (!fallback) throw new Error(`Name the ${direction} of package "${node.name}".`)
          const label = displayPort(node, port, direction, fallback)
          return [port, label.startsWith('port-') ? fallback : label]
        }))
        uniqueNames(Object.values(labels), `${node.name} ${direction}`)
        return labels
      }
      aliases.set(node.id, { inputs: namesForDirection('inputs'), outputs: namesForDirection('outputs') })
    }
    const endpoint = (point: { node: string, port: string }, direction: Direction) => {
      const node = originals.get(point.node)!
      return { node: names[point.node], port: node.kind === 'output' ? node.name : aliases.get(point.node)?.[direction][point.port] ?? point.port }
    }
    const remapBindings = (direction: Direction) => Object.fromEntries(Object.entries(scope[direction]).map(([port, point]) =>
      [ownerPorts?.[direction][port] ?? port, endpoint(point, 'outputs')]))
    const projectedNodes = nodes.map((node): WorkflowInstance => {
      const base = { ...node, id: names[node.id], ui: {} }
      if (node.kind === 'output') return { ...node, ...base, kind: 'output', port: node.name }
      if (node.kind !== 'node') return base
      const definition = source.get(node.definition_id)!
      let definitionId = leafNames.get(node.definition_id)
      if (definition.category === 'package') {
        definitionId = 'package.' + names[node.id]
        const labels = aliases.get(node.id)!
        const rename = (direction: Direction) => Object.fromEntries(Object.entries(definition[direction]).map(([port, shape]) => [labels[direction][port], shape]))
        definitions.set(definitionId, { ...definition, id: definitionId, src: requireName(definition.name, context) + '.json',
          inputs: rename('inputs'), outputs: rename('outputs'), package_labels: undefined })
      }
      return { ...node, ...base, kind: 'node', definition_id: definitionId! }
    })
    const columns = new Map<string, { label: string, order: number }>()
    for (const node of nodes) {
      if (node.kind !== 'output') continue
      const incoming = orderedOutputEdges(scope.workflow, node.id)
      const labels = incoming.map(edge => {
        const producer = originals.get(edge.from.node)!
        return typeof edge.ui.result_label === 'string' ? edge.ui.result_label
          : producer.name + '.' + (aliases.get(producer.id)?.outputs[edge.from.port] ?? displayPort(producer, edge.from.port, 'outputs'))
      })
      if (labels.length > 1) uniqueNames(labels, `${context} / ${node.name}`)
      incoming.forEach((edge, order) => columns.set(edge.id, { label: labels[order], order }))
    }
    const edges = scope.workflow.edges.map((edge): ResolvedScope['workflow']['edges'][number] => {
      const from = endpoint(edge.from, 'outputs'), to = endpoint(edge.to, 'inputs')
      const column = columns.get(edge.id)
      return { id: JSON.stringify([from.node, from.port, to.node, to.port]), from, to,
        ui: column ? { result_label: column.label, result_order: column.order } : {} }
    })
    const children = Object.fromEntries(Object.entries(scope.children).map(([id, child]) =>
      [names[id], visit(child, [...path, requireName(originals.get(id)!.name, context)], aliases.get(id))]))
    return { path, children, inputs: remapBindings('inputs'), outputs: remapBindings('outputs'), interfaces: {},
      workflow: { ...scope.workflow, id: path.join('.') || requireName(scope.workflow.name, context), nodes: projectedNodes, edges,
        ui: { log_preview_rows: scope.workflow.ui.log_preview_rows ?? 100 } } }
  }
  const root = visit(design.root, [])
  return { graph: { root, definitions: [...definitions.values()] }, names }
}
