import { canonicalJson, NodeDefinition, parseWorkflow, Shape, ResolvedScope, ResolvedWorkflow, WorkflowInstance, WorkflowInterfaces, WorkflowProposal } from '../../shared/dsl.js'
import { orderedOutputEdges } from '../../shared/naming.js'
import { nameExecution } from './executionNames.js'

const sorted = (values: string[]) => values.sort((a, b) => a < b ? -1 : a > b ? 1 : 0)
const portAdapter = (adapters: Record<string, string>, port: string) => Object.hasOwn(adapters, port) ? adapters[port] : 'identity'
const quote = (value: string) => JSON.stringify(value)

export function effectiveInterface(node: Extract<WorkflowInstance, { kind: 'node' }>, definition: NodeDefinition): WorkflowInterfaces[string] {
  const id = node.name
  const policy = node.execution ?? { mode: 'call' as const, inputs: {}, outputs: {} }
  const ports = sorted(Object.keys(definition.inputs))
  const outputs = sorted(Object.keys(definition.outputs))
  if (definition.category === 'package' && node.execution) throw new Error(`${node.name}: execution adapters are not supported on packages`)
  for (const [direction, adapters] of [['inputs', policy.inputs], ['outputs', policy.outputs]] as const) {
    for (const key of Object.keys(adapters)) if (!Object.hasOwn(definition[direction], key)) throw new Error(`${id}.${key} is not a declared ${direction} port`)
  }
  if (policy.mode === 'map' && (new Set(policy.over).size !== policy.over.length || policy.over.some(port => !ports.includes(port)))) throw new Error(`${id} has invalid mapped ports`)
  const shape = (native: Shape, adapter: string, input: boolean): Shape => {
    if (adapter === 'identity') return native
    const remove = input ? adapter === 'wrap' : adapter === 'unwrap'
    if (remove) { if (!Array.isArray(native)) throw new Error(`${id} adapter requires an array schema`); return native[0] }
    return [native]
  }
  const inputs = Object.fromEntries(ports.map(port => {
    const item = shape(definition.inputs[port], portAdapter(policy.inputs, port), true)
    return [port, policy.mode === 'map' && policy.over.includes(port) ? [item] : item]
  })) as Record<string, Shape>
  const resultShapes = Object.fromEntries(outputs.map(port => {
    const item = shape(definition.outputs[port], portAdapter(policy.outputs, port), false)
    return [port, policy.mode === 'map' ? [item] : item]
  })) as Record<string, Shape>
  return { inputs, outputs: resultShapes, adaptation: canonicalJson(policy) }
}

/** Compile explicit boundary policies into Python, without inspecting runtime values or using an agent. */
export function compileWorkflow(resolved: ResolvedWorkflow): WorkflowProposal {
  resolved = nameExecution(resolved).graph
  const scopes: string[] = []
  const interfaces: WorkflowInterfaces = {}
  function emit(scope: ResolvedScope, symbol: string): void {
    const children: Record<string, string> = Object.create(null)
    for (const [id, child] of Object.entries(scope.children)) {
      if (Object.values(scope.inputs).some(binding => binding.node === id)) continue
      children[id] = '_package_' + id.replace(/\./g, '__')
      emit(child, children[id])
    }
    const compiled = compileScope(scope, resolved.definitions, symbol, children)
    Object.assign(interfaces, compiled.interfaces)
    scopes.push(compiled.code)
  }
  emit(resolved.root, 'execute')
  return { entrypoint: resolved.root.workflow.src, interfaces, files: [{ path: resolved.root.workflow.src.split(':')[0],
    content: ['import prefect', 'from prefect.cache_policies import NO_CACHE', '', ...scopes].join('\n') }] }
}

function compileScope(scope: ResolvedScope, definitions: NodeDefinition[], entry: string, children: Record<string, string>): { interfaces: WorkflowInterfaces, code: string } {
  const workflow = scope.workflow
  const nested = entry !== 'execute'

  parseWorkflow(workflow, definitions, { checkPortTypes: false })
  const interfaces: WorkflowInterfaces = Object.create(null)
  const helpers: string[] = []
  const calls: string[] = [nested ? 'def workflow(inputs, values, configuration):' : 'def workflow(values, configuration):', '    ctx.begin_flow(scope_id)']
  const steps: string[] = []
  const pending = new Map(workflow.nodes.map(node => [node.id, node]))
  const symbols = new Map([...pending.keys()].map(id => [id, 'value_' + id.replace(/\./g, '__')]))
  const done = new Set<string>()
  const expression = (policy: string, value: string) => policy === 'wrap' ? `[${value}]` : policy === 'unwrap' ? `_one(${value})` : value
  while (pending.size) {
    const ready = sorted([...pending.keys()].filter(id => workflow.edges.filter(edge => edge.to.node === id).every(edge => done.has(edge.from.node))))
    if (!ready.length) throw new Error('Workflow contains a cycle')
    for (const id of ready) {
      const node = pending.get(id)!
      const symbol = symbols.get(id)!
      const incoming = workflow.edges.filter(edge => edge.to.node === id)
      const upstream = (port: string) => {
        const edge = incoming.find(edge => edge.to.port === port)!
        const source = workflow.nodes.find(item => item.id === edge.from.node)!
        return source.kind === 'variable' ? symbols.get(source.id)! : `${symbols.get(source.id)}[${quote(edge.from.port)}]`
      }
      const bindings = sorted(Object.keys(scope.inputs)).filter(port => scope.inputs[port].node === id).map(port => [port, scope.inputs[port]] as const)
      if (bindings.length) {
        const supplied = `{${bindings.map(([port, binding]) => `${quote(binding.port)}: inputs[${quote(port)}]`).join(', ')}}`
        steps.push('    @prefect.task(cache_policy=NO_CACHE, retries=0, persist_result=False, log_prints=True)', `    def _step_${symbol}(values):`,
          `        return ctx.bound_input(scope_id, ${quote(id)}, values)`, '')
        calls.push(`    ${symbol} = ctx.step(${quote(id)}, _step_${symbol}, values=${supplied})`)
        if (node.kind === 'node') interfaces[id] = effectiveInterface(node, definitions.find(item => item.id === node.definition_id)!)
      } else if (children[id]) {
        if (node.kind !== 'node') throw new Error('Package must be a node instance')
        const definition = definitions.find(item => item.id === node.definition_id)!
        interfaces[id] = effectiveInterface(node, definition)
        calls.push(`    ${symbol} = ctx.package(${quote(id)}, ${children[id]}, {${Object.keys(definition.inputs).sort().map(port => `${quote(port)}: ${upstream(port)}`).join(', ')}})`)
      } else if (node.kind === 'variable') {
        steps.push('    @prefect.task(cache_policy=NO_CACHE, retries=0, persist_result=False, log_prints=True)', `    def _step_${symbol}(value):`,
          `        ctx.log_call(${quote(id)}, "variable", {"value": value}, {})`, `        result = ctx.variable(${quote(id)}, value)`,
          `        ctx.log_result(${quote(id)}, result)`, '        return result', '')
        calls.push(`    ${symbol} = ctx.step(${quote(id)}, _step_${symbol}, value=values[${quote(id)}])`)
      }
      else if (node.kind === 'variables') {
        steps.push('    @prefect.task(cache_policy=NO_CACHE, retries=0, persist_result=False, log_prints=True)', `    def _step_${symbol}(values):`,
          `        ctx.log_call(${quote(id)}, "variables", values, {})`, `        result = ctx.variables(${quote(id)}, values)`,
          `        ctx.log_result(${quote(id)}, result)`, '        return result', '')
        calls.push(`    ${symbol} = ctx.step(${quote(id)}, _step_${symbol}, values=values[${quote(id)}])`)
      }
      else if (node.kind === 'output') {
        const columns = orderedOutputEdges(workflow, id)
        const value = columns.length === 1 ? upstream(node.port) : `{${columns.map(edge => {
          const source = workflow.nodes.find(item => item.id === edge.from.node)!
          const value = source.kind === 'variable' ? symbols.get(source.id)! : `${symbols.get(source.id)}[${quote(edge.from.port)}]`
          return `${quote(String(edge.ui.result_label))}: ${value}`
        }).join(', ')}}`
        steps.push('    @prefect.task(cache_policy=NO_CACHE, retries=0, persist_result=False, log_prints=True)', `    def _step_${symbol}(value):`,
          `        ctx.log_call(${quote(id)}, "output collection", {"value": value}, {})`, `        result = ctx.output(${quote(id)}, value)`,
          `        ctx.log_result(${quote(id)}, result)`, '        return result', '')
        calls.push(`    ctx.step(${quote(id)}, _step_${symbol}, value=${value})`)
      }
      else {
        const definition = definitions.find(item => item.id === node.definition_id)!
        const policy = node.execution ?? { mode: 'call' as const, inputs: {}, outputs: {} }
        const ports = sorted(Object.keys(definition.inputs))
        const outputs = sorted(Object.keys(definition.outputs))
        interfaces[id] = effectiveInterface(node, definition)
        const adapted = policy.mode === 'map' || [...Object.values(policy.inputs), ...Object.values(policy.outputs)].some(item => item !== 'identity')
        if (adapted) {
          const helper = `_adapt_${symbol}`
          helpers.push(`def ${helper}(inputs, call_module, disabled_inputs):`, '    def call(values):',
            `        result = call_module({${ports.map(port => `${quote(port)}: None if ${quote(port)} in disabled_inputs else ${expression(portAdapter(policy.inputs, port), `values[${quote(port)}]`)}`).join(', ')}})`,
            `        return {${outputs.map(port => `${quote(port)}: ${expression(portAdapter(policy.outputs, port), `result[${quote(port)}]`)}`).join(', ')}}`)
          if (policy.mode === 'call') helpers.push('    return call(inputs)')
          else {
            const over = sorted([...policy.over])
            helpers.push(`    lengths = [len(inputs[port]) for port in [${over.map(quote).join(', ')}] if port not in disabled_inputs]`)
            if (policy.length === 'strict') helpers.push('    if len(set(lengths)) > 1:', '        raise ValueError("Mapped inputs must have equal lengths")')
            helpers.push(`    rows = [call({**inputs, ${over.map(port => `${quote(port)}: None if ${quote(port)} in disabled_inputs else inputs[${quote(port)}][index]`).join(', ')}}) for index in range(min(lengths) if lengths else 1)]`,
              `    return {${outputs.map(port => `${quote(port)}: [row[${quote(port)}] for row in rows]`).join(', ')}}`)
          }
          helpers.push('', '')
        }
        const configPorts = sorted(Object.keys(definition.config))
        const reserved = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield wait_for return_state self cls ctx node_id task'.split(' '))
        const named = definition.call_style === 'named' && [...ports, ...configPorts].every(port => /^[A-Za-z_]\w*$/.test(port) && !reserved.has(port) && !port.startsWith('_adapt_'))
        const inputExpression = `{${ports.map(port => `${quote(port)}: ${port}`).join(', ')}}`
        const configExpression = `{${configPorts.map(port => `${quote(port)}: ${port}`).join(', ')}}`
        // Structured contracts can contain names that cannot be Python keyword arguments.
        const signature = named ? [...ports, ...(configPorts.length ? ['*', ...configPorts] : [])].join(', ') : 'inputs, config'
        steps.push('    @prefect.task(cache_policy=NO_CACHE, retries=0, persist_result=False, log_prints=True)', `    def _step_${symbol}(${signature}):`,
          `        ctx.log_call(${quote(id)}, ${quote(definition.name)}, ${named ? inputExpression : 'inputs'}, ${named ? configExpression : 'config'})`,
          `        result = ctx.node(${quote(id)}, ${named ? inputExpression : 'inputs'}, ${named ? configExpression : 'config'}${adapted ? `, adapter=_adapt_${symbol}` : ''})`,
          `        ctx.log_result(${quote(id)}, result)`, '        return result', '')
        const argumentsExpression = named
          ? [...ports.map(port => `${port}=${upstream(port)}`), ...configPorts.map(port => `${port}=configuration[${quote(id)}][${quote(port)}]`)].join(', ')
          : `inputs={${ports.map(port => `${quote(port)}: ${upstream(port)}`).join(', ')}}, config=configuration[${quote(id)}]`
        calls.push(`    ${symbol} = ctx.step(${quote(id)}, _step_${symbol}${argumentsExpression ? `, ${argumentsExpression}` : ''})`)
      }
      pending.delete(id); done.add(id)
    }
  }
  parseWorkflow(workflow, definitions, { interfaces })
  const prelude = helpers.some(line => line.includes('_one(')) ? ['def _one(value):', '    if len(value) != 1:', '        raise ValueError("Unwrap requires exactly one item")', '    return value[0]', '', ''] : []
  calls.push(nested ? '    return ctx.package_outputs(scope_id)' : '    return ctx.finish()')
  const header = nested ? `def ${entry}(ctx, scope_id, inputs, dependencies):` : 'def execute(ctx):'
  const documentation = nested
    ? ['    """Run the package as a Prefect child flow.', '', '    Parameters', '    ----------',
      '    ctx : PrefectWorkflowAdapter', '        Execution adapter for this run.',
      '    scope_id : str', '        Package instance identifier.',
      '    inputs : dict', '        Values supplied to the package ports.',
      '    dependencies : list', '        Upstream Prefect task futures.',
      '', '    Returns', '    -------', '    prefect.states.State', '        Completed child flow state.', '    """']
    : ['    """Run the captured workflow and record tasks and outputs in Prefect.', '', '    Parameters', '    ----------',
      '    ctx : PrefectWorkflowAdapter', '        Execution adapter with captured values and configuration.',
      '', '    Returns', '    -------', '    dict', '        The selected workflow results.', '    """']
  return { interfaces, code: [header, ...documentation, ...(nested ? [] : ['    scope_id = None']), ...[...prelude, ...helpers].map(line => line ? `    ${line}` : ''),
    ...steps, '    @prefect.flow(name=ctx.display_name(scope_id), flow_run_name=ctx.display_name(scope_id), validate_parameters=False, retries=0, log_prints=True)',
    ...calls.map(line => `    ${line}`), '',
    nested ? '    return workflow(inputs, *ctx.scope_parameters(scope_id), wait_for=dependencies, return_state=True)' : '    return workflow(ctx.values, ctx.configuration)', ''].join('\n') }
}
