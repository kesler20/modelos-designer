import type { Workflow, WorkflowInstance } from './dsl.js'

export function snakeName(name: string): string {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

export function requireName(name: string, context: string): string {
  const key = snakeName(name)
  if (!key) throw new Error(`Rename "${name}" in ${context} to a name that can be used in Python.`)
  return /^[0-9]/.test(key) ? 'n_' + key : key
}

export const namedWorkflowSource = (name: string) => `generated/workflows/${requireName(name, 'the workflow')}.py:execute`
export const namedNodeSource = (name: string) => `generated/nodes/${requireName(name, 'the node registry')}.py`

export function workflowSource(workflow: Pick<Workflow, 'id' | 'name' | 'src'>): string {
  return workflow.src === `generated/workflows/${workflow.id}.py:execute` ? namedWorkflowSource(workflow.name) : workflow.src
}

export function uniqueNames(names: string[], context: string): void {
  const seen = new Map<string, string>()
  for (const name of names) {
    const key = requireName(name, context)
    const previous = seen.get(key)
    if (previous !== undefined) throw new Error(`Rename "${previous}" or "${name}" in ${context}. Both use the name "${key}".`)
    seen.set(key, name)
  }
}

export function displayPort(node: WorkflowInstance, port: string, direction: 'inputs' | 'outputs', fallback = port): string {
  const data = node.ui.data as { display_names?: Record<string, Record<string, string>>, package_labels?: Record<string, Record<string, string>> } | undefined
  return data?.display_names?.[direction]?.[port]?.trim() || data?.package_labels?.[direction]?.[port]?.trim() || fallback
}

export function orderedOutputEdges(workflow: Workflow, output: string): Workflow['edges'] {
  return workflow.edges.filter(edge => edge.to.node === output).sort((a, b) => {
    const left = typeof a.ui.result_order === 'number' ? a.ui.result_order : Number.MAX_SAFE_INTEGER
    const right = typeof b.ui.result_order === 'number' ? b.ui.result_order : Number.MAX_SAFE_INTEGER
    return left - right || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  })
}

export function preserveOutputOrder(workflow: Workflow): Workflow {
  const positions = new Map<string, number>()
  for (const node of workflow.nodes) {
    if (node.kind === 'output') orderedOutputEdges(workflow, node.id).forEach((edge, index) => positions.set(edge.id, index))
  }
  return { ...workflow, edges: workflow.edges.map(edge => positions.has(edge.id)
    ? { ...edge, ui: { ...edge.ui, result_order: positions.get(edge.id)! } } : edge) }
}
