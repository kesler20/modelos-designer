import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { parseArgs } from 'node:util'
import { GenerationUseCase } from './generation.js'
import { WorkspaceAdapter } from './workspace.js'
import { PythonClient } from './python.js'
import { projectRoot, pythonExecutable, prefectUrl } from './config.js'

const { values } = parseArgs({ options: {
  file: { type: 'string' }, name: { type: 'string' },
  category: { type: 'string', default: 'transformation' }, request: { type: 'string' }, approve: { type: 'boolean', default: false },
} })
const store = new WorkspaceAdapter(projectRoot)
const generation = new GenerationUseCase(store, new PythonClient(pythonExecutable, projectRoot, prefectUrl))
if (values.request) {
  if (!values.approve || values.file) throw new Error('Use --request <id> --approve to publish a staged node')
  const result = await store.exists(`requests/.datasets/${values.request}/dataset.json`)
    ? await generation.approveDataset(values.request) : await generation.approve(values.request)
  console.log(JSON.stringify(result, null, 2))
} else {
  if (!values.file) throw new Error('Provide --file, --name and --category connector|transformation|dataset')
  if (!['connector', 'transformation', 'dataset'].includes(values.category)) throw new Error('Invalid node category')
  const file = path.resolve(values.file)
  const draft = { name: values.name?.trim() || path.basename(file, path.extname(file)), namespace: '',
    category: values.category as 'connector' | 'transformation' | 'dataset', prompt: '' }
  const bytes = await fs.readFile(file)
  const relative = path.relative(store.root, file).split(path.sep).join('/')
  const sourcePath = !relative.startsWith('../') && !path.isAbsolute(relative) ? relative : undefined
  const existing = sourcePath ? (await generation.definitions()).find(node => (node.dataset?.src ?? node.src.split(':')[0]) === sourcePath) : undefined
  if (existing) {
    console.log(JSON.stringify(values.approve ? await generation.inspectNode(existing.id) : existing, null, 2))
  } else if (draft.category === 'dataset') {
    const staged = await generation.stageDataset(draft, { name: path.basename(file), content: bytes.toString('base64'), encoding: 'base64', path: sourcePath })
    console.log(JSON.stringify(values.approve ? await generation.approveDataset(staged.id) : staged, null, 2))
  } else {
    const staged = await generation.importNode(draft, { name: path.basename(file), content: bytes.toString('utf8'), path: sourcePath })
    console.log(JSON.stringify(values.approve ? await generation.approve(staged.id) : staged, null, 2))
  }
}
