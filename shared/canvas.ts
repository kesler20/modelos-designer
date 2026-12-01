import { ExecutionSchema, JsonObject, JsonValue, NodeDefinition, Shape, ShapeSchema, Workflow, WorkflowInstance, WorkflowSchema } from './dsl.js'
import { sourceNamespace } from './sourceFolders.js'
import { namedWorkflowSource } from './naming.js'

export type LegacyCanvas = { name: string, version: number, nodes: JsonObject[], edges: JsonObject[], [key: string]: JsonValue }
const object = (value: JsonValue | undefined): JsonObject => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const text = (value: JsonValue | undefined) => typeof value === 'string' ? value : ''
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value, (key, item) => {
  if (typeof item === 'number' && !Number.isFinite(item)) throw new Error(`Canvas field ${key} must contain a finite number`)
  return item
})) as T

function joinShape(left: Shape, right: Shape): Shape {
  if (JSON.stringify(left) === JSON.stringify(right)) return left
  if ((left === 'integer' || left === 'number') && (right === 'integer' || right === 'number')) return 'number'
  if (Array.isArray(left) && Array.isArray(right)) return [joinShape(left[0], right[0])]
  if (left && right && typeof left === 'object' && typeof right === 'object' && !Array.isArray(left) && !Array.isArray(right)
    && Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.prototype.hasOwnProperty.call(right, key))) {
    return Object.fromEntries(Object.entries(left).map(([key, shape]) => [key, joinShape(shape, right[key])]))
  }
  return 'json'
}

export function inferShape(value: JsonValue): Shape {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return 'integer'
  if (value === null) return 'null'
  if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') return typeof value as Shape
  if (Array.isArray(value)) {
    const shapes = value.map(inferShape)
    return [shapes.length ? shapes.slice(1).reduce(joinShape, shapes[0]) : 'json']
  }
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, inferShape(field)]))
}

/** Retain original JSON under ui so translation never rewrites the saved legacy document. */
export function canvasToWorkflow(canvas: LegacyCanvas, workflowId: string): Workflow {
  const saved = clone(canvas)
  const { nodes, edges, ...canvasUi } = saved
  const instances: WorkflowInstance[] = nodes.map(node => {
    const data = object(node.data)
    const base = { id: text(node.id), name: text(data.name), breakpoint: data.switched_on === false, ui: node }
    const kind = text(data.node_type)
    if (kind === 'Variable') {
      const controls = object(data.configs)
      const config = object(data.config)
      const value = Object.prototype.hasOwnProperty.call(controls, 'value') ? controls.value
        : Object.prototype.hasOwnProperty.call(config, 'value') ? config.value : config.config_value
      if (value === undefined) throw new Error(`Variable ${base.name} has no saved value`)
      const ports = Object.keys(object(data.output_schema))
      if (ports.length !== 1) throw new Error(`Variable ${base.name} must have exactly one output port`)
      const declared = ShapeSchema.safeParse(object(data.output_schema)[ports[0]])
      return { ...base, breakpoint: false, kind: 'variable', port: ports[0], schema: declared.success ? declared.data : inferShape(value), value, enabled: data.switched_on !== false }
    }
    if (kind === 'Output') {
      const ports = Object.keys(object(data.input_schema))
      if (ports.length !== 1) throw new Error(`Output ${base.name} must have exactly one input port`)
      return { ...base, kind: 'output', port: ports[0] }
    }
    if (kind === 'Variables') return { ...base, kind: 'variables', values: object(data.values), schemas: object(data.output_schema) } as WorkflowInstance
    return { ...base, kind: 'node', definition_id: text(data.definition_id) || text(data.id), config: object(data.config), ...(data.execution ? { execution: ExecutionSchema.parse(data.execution) } : {}) }
  })
  return WorkflowSchema.parse({ version: 1, id: workflowId, name: saved.name,
    src: text(saved.workflow_script) || namedWorkflowSource(saved.name), nodes: instances,
    edges: edges.map(edge => ({ id: text(edge.id), from: { node: text(edge.source), port: text(edge.sourceHandle) },
      to: { node: text(edge.target), port: text(edge.targetHandle) }, ui: edge })), ui: canvasUi })
}

export function workflowToCanvas(workflow: Workflow, definitions: NodeDefinition[] = []): LegacyCanvas {
  const definitionMap = new Map(definitions.map(definition => [definition.id, definition]))
  const canvas = clone(workflow.ui)
  return { ...canvas, name: workflow.name, version: typeof canvas.version === 'number' ? canvas.version : 1,
    nodes: workflow.nodes.map(instance => {
      const ui = clone(instance.ui)
      const data = object(ui.data)
      const definition = instance.kind === 'node' ? definitionMap.get(instance.definition_id) : undefined
      const restored: JsonObject = { ...(!ui.data && definition ? catalogueDefinition(definition) : data), name: instance.name }
      if ('switched_on' in data || instance.breakpoint || !ui.data || instance.kind === 'variable') restored.switched_on = instance.kind === 'variable' ? instance.enabled : !instance.breakpoint
      if (!('id' in restored)) restored.id = instance.id
      if (instance.kind === 'node') {
        if (definition?.category === 'package') Object.assign(restored, {
          src: definition.src, input_schema: definition.inputs, output_schema: definition.outputs, package_labels: definition.package_labels ?? {},
        })
        if (instance.execution) restored.execution = clone(instance.execution) as unknown as JsonValue
        if (Object.keys(instance.config).length || 'config' in data) restored.config = clone(instance.config)
        if ('definition_id' in data || data.id !== instance.definition_id) restored.definition_id = instance.definition_id
        if (!ui.data && definition) Object.assign(restored, { id: instance.id, config: clone(instance.config), definition_id: definition.id })
      } else if (instance.kind === 'variables') {
        Object.assign(restored, { values: clone(instance.values), output_schema: clone(instance.schemas) })
        if (!ui.data) Object.assign(restored, { node_type: 'Variables', src: '', input_schema: {} })
      } else if (instance.kind === 'variable') {
        const key = 'configs' in data || !('config' in data) ? 'configs' : 'config'
        restored[key] = { ...object(data[key]), value: clone(instance.value) }
        if (!ui.data) Object.assign(restored, { node_type: 'Variable', src: '', input_schema: {}, output_schema: { [instance.port]: instance.schema } })
      } else if (!ui.data) Object.assign(restored, { node_type: 'Output', src: '', input_schema: { [instance.port]: null }, output_schema: {} })
      return { ...ui, id: instance.id, type: ui.type ?? (instance.kind === 'node' ? 'systemCard' : `${instance.kind}Card`),
        position: ui.position ?? { x: 0, y: 0 }, data: restored }
    }),
    edges: workflow.edges.map(edge => ({ ...clone(edge.ui), id: edge.id, source: edge.from.node, sourceHandle: edge.from.port,
      target: edge.to.node, targetHandle: edge.to.port })),
  }
}

export function catalogueDefinition(definition: NodeDefinition): JsonObject {
  return { id: definition.id, name: definition.name,
    namespace: definition.category === 'utility' ? definition.namespace : sourceNamespace(definition.dataset?.src ?? definition.src), src: definition.src,
    ...(definition.dataset ? { dataset_columns: Object.fromEntries((definition.dataset.columns ?? Object.keys(definition.outputs).filter(name => name !== definition.dataset!.matrix_port)).map(name => [name, definition.outputs[name]])), dataset_column_order: definition.dataset.columns ?? Object.keys(definition.outputs).filter(name => name !== definition.dataset!.matrix_port), dataset_matrix_port: definition.dataset.matrix_port, dataset_rows: definition.dataset.rows } : {}),
    ...(definition.category === 'package' ? { package_id: definition.id, package_labels: definition.package_labels ?? {} } : {}),
    node_type: definition.category === 'package' ? 'Package' : definition.category === 'utility' ? 'Utility' : definition.category === 'connector' ? 'Connector' : definition.category === 'dataset' ? 'DataSet' : 'Node',
    switched_on: true, input_schema: definition.inputs, output_schema: definition.outputs, config_schema: definition.config, config: definition.defaults }
}
