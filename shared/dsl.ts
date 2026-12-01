import { z } from 'zod'
import { displayPort } from './naming.js'
import { isSourceReference } from './sourceFolders.js'

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject
export type JsonObject = { [key: string]: JsonValue }
export type Shape = 'number' | 'integer' | 'string' | 'boolean' | 'null' | 'json' | [Shape] | { [key: string]: Shape }

export const JsonSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.null(), z.boolean(), z.number().finite(), z.string(), z.array(JsonSchema), z.record(JsonSchema),
]))
export const ShapeSchema: z.ZodType<Shape> = z.lazy(() => z.union([
  z.enum(['number', 'integer', 'string', 'boolean', 'null', 'json']), z.tuple([ShapeSchema]), z.record(ShapeSchema),
]))
export const FieldsSchema = z.record(ShapeSchema)
export const WorkflowInterfacesSchema = z.record(z.object({
  inputs: FieldsSchema, outputs: FieldsSchema, adaptation: z.string().trim().min(1).optional(),
}).strict())
export type WorkflowInterfaces = z.infer<typeof WorkflowInterfacesSchema>
type WorkflowValidation = { interfaces?: WorkflowInterfaces, checkPortTypes?: boolean }
export const ValuesSchema = z.record(JsonSchema)
const Id = z.string().min(1).regex(/^[a-zA-Z0-9_.-]+$/, 'Use letters, numbers, dots, underscores or hyphens for IDs')
  .refine(value => value !== '.' && value !== '..', 'An ID cannot be a directory segment')
const Name = z.string().min(1).refine(value => value.trim().length > 0, 'A name cannot be blank')
const Ui = z.record(JsonSchema)
export const SourceReferenceSchema = z.string().refine(isSourceReference, 'Expected a source file path with an optional entrypoint')
export const LegacyCatalogueRecordSchema = z.object({
  id: Id,
  name: Name,
  src: SourceReferenceSchema,
  node_type: z.string().optional(),
  switched_on: z.boolean().optional(),
  input_schema: Ui.optional(),
  output_schema: Ui.optional(),
  config_schema: Ui.optional(),
  config: Ui.optional(),
}).catchall(JsonSchema)
export const NodeDefinitionSchema = z.object({
  version: z.literal(1), id: Id, name: Name, namespace: z.string(),
  category: z.enum(['connector', 'dataset', 'transformation', 'utility', 'package']), prompt: z.string(),
  inputs: FieldsSchema, config: FieldsSchema, defaults: ValuesSchema, outputs: FieldsSchema,
  src: SourceReferenceSchema,
  source_sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  source_review_baseline: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  dataset: z.object({ src: SourceReferenceSchema, sha256: z.string().regex(/^[a-f0-9]{64}$/), matrix_port: Name, rows: z.number().int().nonnegative(), columns: z.array(Name).optional() }).strict().optional(),
  package_labels: z.object({ inputs: z.record(z.string()), outputs: z.record(z.string()) }).optional(),
  call_style: z.enum(['named', 'structured']).default('structured'),
  return_style: z.enum(['value', 'fields']).default('fields'),
}).strict()
export type NodeDefinition = z.infer<typeof NodeDefinitionSchema>

const InstanceBase = { id: Id, name: Name, breakpoint: z.boolean(), ui: Ui }
const PortAdapters = z.record(z.enum(['identity', 'wrap', 'unwrap']))
export const ExecutionSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('call'), inputs: PortAdapters, outputs: PortAdapters }).strict(),
  z.object({ mode: z.literal('map'), inputs: PortAdapters, outputs: PortAdapters,
    over: z.array(Name).min(1), length: z.enum(['strict', 'shortest']) }).strict(),
])
export const InstanceSchema = z.discriminatedUnion('kind', [
  z.object({ ...InstanceBase, kind: z.literal('variable'), port: Name, schema: ShapeSchema, value: JsonSchema, enabled: z.boolean().default(true) }).strict(),
  z.object({ ...InstanceBase, kind: z.literal('variables'), schemas: z.record(z.tuple([ShapeSchema])).refine(fields => Object.keys(fields).length > 0, 'Add at least one variable'), values: z.record(z.array(JsonSchema)) }).strict(),
  z.object({ ...InstanceBase, kind: z.literal('node'), definition_id: Id, config: ValuesSchema, execution: ExecutionSchema.optional() }).strict(),
  z.object({ ...InstanceBase, kind: z.literal('output'), port: Name }).strict(),
])
export type WorkflowInstance = z.infer<typeof InstanceSchema>
export const EndpointSchema = z.object({ node: Id, port: Name }).strict()
export const EdgeSchema = z.object({ id: z.string().min(1), from: EndpointSchema, to: EndpointSchema, ui: Ui }).strict()
export const WorkflowSchema = z.object({
  version: z.literal(1), id: Id, name: Name, src: z.string().min(1), nodes: z.array(InstanceSchema), edges: z.array(EdgeSchema), ui: Ui,
}).strict()
export type Workflow = z.infer<typeof WorkflowSchema>

export const PackageDraftSchema = z.object({ workflow: WorkflowSchema, name: Name, description: z.string().trim().max(12000).optional(), inputNodeIds: z.array(Id), outputNodeIds: z.array(Id).min(1, 'Select at least one output node') }).strict()
export type PackageDraft = z.infer<typeof PackageDraftSchema>
export const PackageSourceSchema = PackageDraftSchema.extend({ version: z.literal(1), id: Id,
  inputs: z.record(EndpointSchema), outputs: z.record(EndpointSchema) })
export type PackageSource = z.infer<typeof PackageSourceSchema>
export type PackagePublication = { definition: NodeDefinition, source: PackageSource, canvas: JsonObject }
export type ResolvedScope = {
  workflow: Workflow
  path: string[]
  packageId?: string
  sourceDigest?: string
  inputs: Record<string, z.infer<typeof EndpointSchema>>
  outputs: Record<string, z.infer<typeof EndpointSchema>>
  children: Record<string, ResolvedScope>
  interfaces: WorkflowInterfaces
}
export type ResolvedWorkflow = { root: ResolvedScope, definitions: NodeDefinition[] }

export type Issue = { path: string, message: string }
export class DslError extends Error {
  constructor(public issues: Issue[]) {
    super(issues.map(issue => `${issue.path} ${issue.message}`).join('\n'))
    this.name = 'DslError'
  }
}
export class CompilationRequiredError extends Error {
  readonly code = 'WORKFLOW_COMPILATION_REQUIRED'
}

const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key)
export function validateValue(shape: Shape, value: unknown, path = '$'): Issue[] {
  if (!JsonSchema.safeParse(value).success) return [{ path, message: 'must be a finite JSON value' }]
  if (shape === 'json') return []
  if (typeof shape === 'string') {
    const matches = shape === 'null' ? value === null : shape === 'integer' ? Number.isSafeInteger(value) : typeof value === shape
    return matches ? [] : [{ path, message: `must be ${shape}` }]
  }
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) return [{ path, message: 'must be an array' }]
    return value.flatMap((item, index) => validateValue(shape[0], item, `${path}[${index}]`))
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [{ path, message: 'must be an object' }]
  const object = value as JsonObject
  return [
    ...Object.entries(shape).flatMap(([key, field]) => own(object, key)
      ? validateValue(field, object[key], `${path}.${key}`)
      : [{ path: `${path}.${key}`, message: 'is required' }]),
    ...Object.keys(object).filter(key => !own(shape, key)).map(key => ({ path: `${path}.${key}`, message: 'is not declared' })),
  ]
}

export function acceptsShape(target: Shape, source: Shape): boolean {
  if ((target === 'number' || target === 'integer') && (source === 'number' || source === 'integer')) return true
  if (target === 'json') return true
  if (source === 'json') return false
  if (typeof target === 'string' || typeof source === 'string') return target === source
  if (Array.isArray(target) || Array.isArray(source)) {
    return Array.isArray(target) && Array.isArray(source) && acceptsShape(target[0], source[0])
  }
  return Object.keys(target).length === Object.keys(source).length && Object.entries(target)
    .every(([key, field]) => own(source, key) && acceptsShape(field, source[key]))
}

export function parseDefinition(value: unknown): NodeDefinition {
  const definition = NodeDefinitionSchema.parse(value)
  const issues = Object.entries(definition.defaults).flatMap(([key, item]) => own(definition.config, key)
    ? validateValue(definition.config[key], item, `defaults.${key}`)
    : [{ path: `defaults.${key}`, message: 'has no configuration schema' }])
  if (issues.length) throw new DslError(issues)
  return definition
}

export function resolvedConfig(definition: NodeDefinition, config: JsonObject): JsonObject {
  const resolved = { ...definition.defaults, ...config }
  const issues = validateValue(definition.config, resolved, 'config')
  if (issues.length) throw new DslError(issues)
  return resolved
}

export function validateWorkflow(workflow: Workflow, definitions: NodeDefinition[], options: WorkflowValidation = {}): Issue[] {
  const issues: Issue[] = []
  if (!workflow.nodes.length) issues.push({ path: 'nodes', message: 'add at least one instance before generating or running' })
  const byDefinition = new Map<string, NodeDefinition>()
  for (const definition of definitions) {
    if (byDefinition.has(definition.id)) issues.push({ path: definition.name, message: 'has a duplicate definition' })
    byDefinition.set(definition.id, parseDefinition(definition))
  }
  const nodes = new Map<string, WorkflowInstance>()
  const inputs = new Map<string, Record<string, Shape>>()
  const outputs = new Map<string, Record<string, Shape>>()
  for (const node of workflow.nodes) {
    if (nodes.has(node.id)) issues.push({ path: node.name, message: 'has a duplicate instance' })
    nodes.set(node.id, node)
    if (node.kind === 'variable') {
      issues.push(...validateValue(node.schema, node.value, `${node.name}.value`))
      inputs.set(node.id, {})
      outputs.set(node.id, { [node.port]: node.schema })
    } else if (node.kind === 'variables') {
      issues.push(...validateValue(node.schemas, node.values, `${node.name}.values`))
      inputs.set(node.id, {})
      outputs.set(node.id, node.schemas)
    } else if (node.kind === 'output') {
      inputs.set(node.id, { [node.port]: 'json' })
      outputs.set(node.id, {})
    } else {
      const definition = byDefinition.get(node.definition_id)
      if (!definition) {
        issues.push({ path: node.name, message: 'references a missing node definition' })
        continue
      }
      const contract = options.interfaces && own(options.interfaces, node.id) ? options.interfaces[node.id] : undefined
      if (contract) {
        for (const ports of ['inputs', 'outputs'] as const) {
          if (canonicalJson(Object.keys(contract[ports]).sort()) !== canonicalJson(Object.keys(definition[ports]).sort())) {
            issues.push({ path: `${node.name}.${ports}`, message: 'must preserve the module port names' })
          }
        }
        if ((canonicalJson(contract.inputs) !== canonicalJson(definition.inputs)
          || canonicalJson(contract.outputs) !== canonicalJson(definition.outputs)) && !contract.adaptation) {
          issues.push({ path: node.name, message: 'must explain its generated interface adaptation' })
        }
      }
      inputs.set(node.id, contract?.inputs ?? definition.inputs)
      outputs.set(node.id, contract?.outputs ?? definition.outputs)
      issues.push(...validateValue(definition.config, { ...definition.defaults, ...node.config }, `${node.name}.config`))
    }
  }
  for (const id of Object.keys(options.interfaces ?? {})) {
    if (nodes.get(id)?.kind !== 'node') issues.push({ path: nodes.get(id)?.name ?? 'Node interface', message: 'must refer to an executable node instance' })
  }
  const connected = new Set<string>()
  const edgeIds = new Set<string>()
  const endpointName = (point: z.infer<typeof EndpointSchema>, direction: 'inputs' | 'outputs') => {
    const node = nodes.get(point.node)
    if (!node) return direction === 'inputs' ? 'Missing destination' : 'Missing source'
    const definition = node.kind === 'node' ? byDefinition.get(node.definition_id) : undefined
    const fallback = definition?.package_labels?.[direction][point.port] ?? (point.port.startsWith('port-') ? 'port' : point.port)
    return `${node.name}.${node.kind === 'output' && point.port.startsWith('port-') ? node.name : displayPort(node, point.port, direction, fallback)}`
  }
  for (const edge of workflow.edges) {
    const path = `${endpointName(edge.from, 'outputs')} → ${endpointName(edge.to, 'inputs')}`
    if (edgeIds.has(edge.id)) issues.push({ path, message: 'has a duplicate connection' })
    edgeIds.add(edge.id)
    const source = outputs.get(edge.from.node)
    const target = inputs.get(edge.to.node)
    if (!source || !own(source, edge.from.port)) issues.push({ path, message: 'references an invalid source port' })
    if (!target || !own(target, edge.to.port)) issues.push({ path, message: 'references an invalid destination port' })
    if (options.checkPortTypes !== false && source && target && own(source, edge.from.port) && own(target, edge.to.port)
      && !acceptsShape(target[edge.to.port], source[edge.from.port])) {
      issues.push({ path, message: 'has incompatible port types' })
    }
    const destination = JSON.stringify([edge.to.node, edge.to.port])
    if (connected.has(destination) && nodes.get(edge.to.node)?.kind !== 'output') issues.push({ path, message: 'duplicates a destination input connection' })
    connected.add(destination)
  }
  for (const [id, fields] of inputs) {
    for (const port of Object.keys(fields)) {
      if (!connected.has(JSON.stringify([id, port]))) issues.push({ path: endpointName({ node: id, port }, 'inputs'), message: 'requires an input connection' })
    }
  }
  const completed = new Set<string>()
  while (completed.size < nodes.size) {
    const ready = [...nodes.keys()].filter(id => !completed.has(id)
      && workflow.edges.filter(edge => edge.to.node === id).every(edge => completed.has(edge.from.node)))
    if (!ready.length) {
      issues.push({ path: 'edges', message: 'contains a cycle or an unresolved dependency' })
      break
    }
    ready.forEach(id => completed.add(id))
  }
  return issues
}

export function parseWorkflow(value: unknown, definitions?: NodeDefinition[], options: WorkflowValidation = {}): Workflow {
  const workflow = WorkflowSchema.parse(value)
  if (definitions) {
    const issues = validateWorkflow(workflow, definitions, options)
    if (issues.length) throw new DslError(issues)
  }
  return workflow
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
  return JSON.stringify(value)
}

/** Values and presentation are parameters, while topology and implementation identify a build. */
export function buildStructure(workflow: Workflow, definitions: NodeDefinition[], sourceHashes: Record<string, string>): JsonObject {
  parseWorkflow(workflow, definitions, { checkPortTypes: false })
  const usedIds = new Set(workflow.nodes.flatMap(node => node.kind === 'node' ? [node.definition_id] : []))
  return {
    compiler: 'modelos-python-12', workflow_id: workflow.id, src: workflow.src,
    nodes: workflow.nodes.map((node): JsonObject => {
      if (node.kind === 'node') return { id: node.id, kind: node.kind, definition_id: node.definition_id, execution: node.execution ?? { mode: 'call', inputs: {}, outputs: {} } }
      if (node.kind === 'variable') return { id: node.id, kind: node.kind, port: node.port, schema: node.schema }
      if (node.kind === 'variables') return { id: node.id, kind: node.kind, schemas: node.schemas }
      return { id: node.id, kind: node.kind, port: node.port }
    }).sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)),
    edges: workflow.edges.map(edge => ({ id: edge.id, from: edge.from, to: edge.to })).sort((a, b) => (canonicalJson(a) < canonicalJson(b) ? -1 : canonicalJson(a) > canonicalJson(b) ? 1 : 0)),
    definitions: definitions.filter(definition => usedIds.has(definition.id)).map(definition => {
      if (!sourceHashes[definition.id]) throw new DslError([{ path: definition.id, message: 'has no verified source hash' }])
      return { id: definition.id, inputs: definition.inputs, config: definition.config, outputs: definition.outputs,
        src: definition.src, call_style: definition.call_style, return_style: definition.return_style, source_hash: sourceHashes[definition.id] }
    }).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  }
}

export const ArtifactSchema = z.object({ path: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()
export const GeneratedBuildSchema = z.object({
  version: z.literal(1), id: Id, workflow_id: Id, fingerprint: z.string(), entrypoint: z.string(),
  interfaces: WorkflowInterfacesSchema.optional(),
  files: z.array(ArtifactSchema).min(1), created_at: z.string(),
}).strict()
export type GeneratedBuild = z.infer<typeof GeneratedBuildSchema>
export type NodeDraft = Pick<NodeDefinition, 'name' | 'namespace' | 'prompt'> & { category: Exclude<NodeDefinition['category'], 'package' | 'utility'> }
export type GenerationRequest = {
  version: 1, id: string, kind: 'node' | 'workflow', status: 'queued' | 'generating' | 'review' | 'ready' | 'failed',
  created_at: string, draft?: NodeDraft, workflow?: Workflow, definitions?: NodeDefinition[],
  resolved?: ResolvedWorkflow,
  source_path?: string,
  source_existing?: boolean,
  fingerprint?: string, error?: string, proposal?: NodeProposal | WorkflowProposal,
}
export type ProposalFile = { path: string, content: string }
export type NodeProposal = { definition: NodeDefinition, files: ProposalFile[] }
export type WorkflowProposal = { entrypoint: string, interfaces: WorkflowInterfaces, files: ProposalFile[] }
export const NodeProposalSchema = z.object({ definition: NodeDefinitionSchema, files: z.array(z.object({ path: z.string(), content: z.string() }).strict()).min(1) }).strict()
export const WorkflowProposalSchema = z.object({ entrypoint: z.string(), interfaces: WorkflowInterfacesSchema, files: z.array(z.object({ path: z.string(), content: z.string() }).strict()).min(1) }).strict()
export type RunSnapshot = { workflow: Workflow, definitions: NodeDefinition[], build: GeneratedBuild, resolved?: ResolvedWorkflow,
  execution?: { graph: ResolvedWorkflow, names: Record<string, string> } }
export type RunState = {
  version: 1, id: string, workflow_id: string, status: 'pending' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled',
  created_at: string, snapshot: RunSnapshot, node_results: Record<string, JsonObject>, results: JsonObject,
  pending_cancellation?: boolean, breakpoint_warnings?: string[], paused_at?: string, paused_flow_run_id?: string, prefect_flow_run_id?: string, prefect_children?: Record<string, string>, prefect_tasks?: Record<string, string>, error?: string,
}
export type RunControl = { breakpoints: Record<string, boolean> }
export interface WorkflowBoundary {
  requestNodeGeneration(draft: NodeDraft): Promise<GenerationRequest>
  approveNode(requestId: string): Promise<NodeDefinition>
  requestWorkflowGeneration(workflow: Workflow): Promise<GenerationRequest>
  startRun(workflow: Workflow): Promise<RunState>
  readRun(runId: string): Promise<RunState>
  resumeRun(runId: string, control: RunControl): Promise<RunState>
  cancelRun(runId: string): Promise<RunState>
}
