import * as fs from 'node:fs/promises'
import { PackageSourceSchema, parseDefinition, Workflow, WorkflowSchema } from '../../shared/dsl.js'
import { namedNodeSource, preserveOutputOrder, requireName, workflowSource } from '../../shared/naming.js'
import { projectRoot } from './config.js'
import { WorkspaceAdapter } from './workspace.js'
import { resolveSourceFolders } from './sourceFolders.js'

const store = new WorkspaceAdapter(projectRoot)
const nodes = (await store.list<unknown>('nodes')).map(parseDefinition)
const definitions = await Promise.all(nodes.map(node => resolveSourceFolders(store, node)))
const workflows = (await store.list<unknown>('workflows')).map(value => WorkflowSchema.parse(value))
const rename = new Map<string, string>()
const owners = new Map<string, string>()
const reserve = (filename: string, name: string) => {
  const key = filename.toLowerCase()
  const owner = owners.get(key)
  if (owner) throw new Error(`Rename "${owner}" or "${name}". Both use the filename ${filename}.`)
  owners.set(key, name)
}
const migrateFile = (from: string, to: string, name: string) => {
  reserve(to, name)
  if (from !== to) rename.set(from, to)
}
const retiredScripts = new Set<string>()
const workflowNames = new Map<string, string>()
const addWorkflow = (workflow: Workflow) => {
  const source = workflowSource(workflow)
  const file = source.split(':')[0].toLowerCase()
  const owner = workflowNames.get(file)
  if (owner && owner !== workflow.id) throw new Error(`Rename "${workflow.name}". Its workflow filename is already in use.`)
  workflowNames.set(file, workflow.id)
  if (source !== workflow.src) retiredScripts.add(workflow.src.split(':')[0])
}
const packages = new Map<string, ReturnType<typeof PackageSourceSchema.parse>>()
for (const workflow of workflows) addWorkflow(workflow)
for (const node of definitions) {
  const [source] = node.src.split(':')
  if (node.category === 'package') {
    const pkg = PackageSourceSchema.parse(await store.read(node.src))
    packages.set(node.id, pkg)
    addWorkflow(pkg.workflow)
    const filename = source.split('/').at(-1)
    const target = filename === node.id + '.package.json'
      ? source.slice(0, -filename.length) + requireName(node.name, 'the package library') + '.package.json' : source
    migrateFile(source, target, node.name)
  } else {
    const target = source === `generated/nodes/${node.id}.py` ? namedNodeSource(node.name) : source
    migrateFile(source, target, node.name)
    if (node.dataset) {
      const filename = node.dataset.src
      const suffix = filename.split('.').at(-1)!
      const target = filename === `generated/datasets/${node.id}.${suffix}`
        ? `generated/datasets/${requireName(node.name, 'the dataset library')}.${suffix}` : filename
      migrateFile(filename, target, node.name + ' data')
    }
  }
}

for (const [from, to] of rename) {
  if ([...rename.keys()].some(source => source.toLowerCase() === to.toLowerCase()))
    throw new Error(`Resolve the overlapping source and destination filename ${to} before migration.`)
  if (await store.exists(to) && !(await store.bytes(from)).equals(await store.bytes(to)))
    throw new Error(`The destination file ${to} already exists. Resolve the filename collision before migration.`)
}

const reference = (value: string) => {
  const [file, symbol] = value.split(':')
  return (rename.get(file) ?? file) + (symbol ? ':' + symbol : '')
}
function migrateWorkflow(workflow: Workflow): Workflow {
  const src = workflowSource(workflow)
  return preserveOutputOrder({ ...workflow, src, ui: { ...workflow.ui, workflow_script: src },
    nodes: workflow.nodes.map(node => {
      const data = node.ui.data
      if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.src !== 'string') return node
      return { ...node, ui: { ...node.ui, data: { ...data, src: reference(data.src) } } }
    }) })
}

for (const [from, to] of rename) if (!await store.exists(to)) await store.writeBytes(to, await store.bytes(from))
for (const node of definitions) {
  const src = reference(node.src)
  const pkg = packages.get(node.id)
  if (pkg) await store.write(src, { ...pkg, workflow: migrateWorkflow(pkg.workflow) })
  await store.write(`nodes/${node.id}.json`, { ...node, src,
    ...(node.dataset ? { dataset: { ...node.dataset, src: reference(node.dataset.src) } } : {}) })
}
for (const workflow of workflows) await store.write(`workflows/${workflow.id}.json`, migrateWorkflow(workflow))
for (const file of [...rename.keys(), ...retiredScripts]) {
  if (owners.has(file.toLowerCase()) || workflowNames.has(file.toLowerCase())) continue
  await fs.rm(store.resolve(file), { force: true })
}
console.log(`Migrated ${workflows.length} canvases, ${packages.size} packages and ${rename.size} filenames.`)
