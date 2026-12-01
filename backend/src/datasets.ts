import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs/promises'
import { catalogueDefinition } from '../../shared/canvas.js'
import { NodeDefinition, NodeDraft, parseDefinition } from '../../shared/dsl.js'
import { PythonClient } from './python.js'
import { hash, WorkspaceAdapter } from './workspace.js'
import { sourceNamespace } from '../../shared/sourceFolders.js'
import { resolveSourceFolders, validateSourcePath } from './sourceFolders.js'
import { namedNodeSource, requireName } from '../../shared/naming.js'

export const tabularExtension = /\.(csv|tsv|xlsx|xls|parquet|feather)$/i
export type TableEdit = { columns: string[], cells: { row: number, column: number, value: string | number | boolean | null }[] }

export class DatasetUseCase {
  constructor(readonly store: WorkspaceAdapter, readonly python: PythonClient) {}
  private async prepare(definition: NodeDefinition, bytes: Buffer): Promise<{ definition: NodeDefinition, source: string }> {
    const staging = `requests/.dataset-${randomUUID()}`
    const stagingPath = this.store.resolve(staging)
    try {
      const dataPath = `${staging}/${definition.dataset!.src.split('/').at(-1)}`
      await this.store.writeBytes(dataPath, bytes)
      const parsed = JSON.parse(await this.python.dataset(this.store.resolve(dataPath))) as { source: string, rows: number, matrix_port: string, columns: string[] }
      const modulePath = `${staging}/main.py`
      await this.store.writeText(modulePath, parsed.source)
      const contract = JSON.parse(await this.python.inspect(this.store.resolve(modulePath)))
      return { definition: parseDefinition({ ...definition, ...contract, namespace: sourceNamespace(definition.dataset!.src), source_sha256: hash(parsed.source), dataset: { ...definition.dataset!, sha256: hash(bytes), rows: parsed.rows, matrix_port: parsed.matrix_port, columns: parsed.columns } }), source: parsed.source }
    } finally { await fs.rm(stagingPath, { recursive: true, force: true }) }
  }
  async stage(draft: NodeDraft, file: { name: string, content: string, encoding?: 'base64', path?: string }): Promise<{ id: string, node: ReturnType<typeof catalogueDefinition> }> {
    if (!tabularExtension.test(file.name)) throw new Error('Select CSV, TSV, XLSX, XLS, Parquet or Feather. Non-tabular files and JSON are not supported')
    const extension = file.name.split('.').at(-1)!.toLowerCase()
    if (!['csv', 'tsv'].includes(extension) && file.encoding !== 'base64') throw new Error('Binary tables require base64 file content')
    const bytes = Buffer.from(file.content, file.encoding ?? 'utf8')
    const id = randomUUID()
    const slug = requireName(draft.name, 'the dataset library')
    const sourcePath = validateSourcePath(this.store, file.path ?? `generated/datasets/${slug}.${extension}`, true)
    if ((!file.path && await this.store.exists(sourcePath)) || await this.store.exists(namedNodeSource(draft.name)))
      throw new Error(`Rename "${draft.name}". Its generated dataset filename is already in use.`)
    const sourceExisting = !!file.path && await this.store.exists(sourcePath)
    if (!sourcePath.toLowerCase().endsWith(`.${extension}`)) throw new Error('Dataset source path must match the uploaded format')
    const definition = parseDefinition({ version: 1, id, ...draft, category: 'dataset', src: namedNodeSource(draft.name) + ':main',
      dataset: { src: sourcePath, sha256: hash(bytes), rows: 0, matrix_port: 'data' }, inputs: {}, config: {}, defaults: {}, outputs: {}, call_style: 'named', return_style: 'fields' })
    const prepared = await this.prepare(definition, bytes)
    await this.store.writeBytes(`requests/.datasets/${id}/table.${extension}`, bytes)
    await this.store.write(`requests/.datasets/${id}/dataset.json`, prepared.definition)
    await this.store.write(`requests/.datasets/${id}/source-state.json`, { existing: sourceExisting })
    return { id, node: catalogueDefinition(prepared.definition) }
  }
  async approve(id: string): Promise<ReturnType<typeof catalogueDefinition>> {
    const staged = parseDefinition(await this.store.read(`requests/.datasets/${id}/dataset.json`))
    const bytes = await this.store.bytes(`requests/.datasets/${id}/table.${staged.dataset!.src.split('.').at(-1)}`)
    const prepared = await this.prepare(staged, bytes)
    const sourceState = await this.store.exists(`requests/.datasets/${id}/source-state.json`)
      ? await this.store.read<{ existing: boolean }>(`requests/.datasets/${id}/source-state.json`) : { existing: false }
    if (sourceState.existing && !await this.store.exists(staged.dataset!.src)) throw new Error('Dataset source moved or was removed after staging. Import it again')
    if (await this.store.exists(staged.dataset!.src) && hash(await this.store.bytes(staged.dataset!.src)) !== hash(bytes)) throw new Error('Dataset source changed after staging. Import it again')
    if (!await this.store.exists(staged.dataset!.src)) await this.store.writeBytes(staged.dataset!.src, bytes)
    await this.store.writeText(staged.src.split(':')[0], prepared.source)
    await this.store.write(`nodes/${id}.json`, prepared.definition)
    return catalogueDefinition(prepared.definition)
  }
  async refresh(definition: NodeDefinition): Promise<NodeDefinition> {
    const prepared = await this.prepare(definition, await this.store.bytes(definition.dataset!.src))
    await this.store.writeText(definition.src.split(':')[0], prepared.source)
    await this.store.write(`nodes/${definition.id}.json`, prepared.definition)
    return prepared.definition
  }
  async editor(definition: NodeDefinition, limit: number, offset: number) {
    const filename = definition.dataset!.src
    const revision = hash(await this.store.bytes(filename))
    const script = this.python.runtimeRoot + '/runtime/edit_table.py'
    const table = JSON.parse(await this.python.command([script, this.store.resolve(filename), String(limit), String(offset)]))
    if (revision !== hash(await this.store.bytes(filename))) throw new Error('Table changed. Reload the editor.')
    return { ...table, filename, revision, editable: !table.readOnlyReason }
  }

  async saveEditor(definition: NodeDefinition, revision: string, edit: TableEdit): Promise<void> {
    const filename = definition.dataset!.src
    const staging = 'requests/.edit-table-' + randomUUID()
    const snapshot = staging + '/original/' + filename.split('/').at(-1)
    const output = staging + '/' + filename.split('/').at(-1)
    const bytes = await this.store.bytes(filename)
    if (hash(bytes) !== revision) throw new Error('Table changed on disk. Reload before saving.')
    try {
      await this.store.writeBytes(snapshot, bytes)
      await this.store.write(staging + '/edit.json', edit)
      const script = this.python.runtimeRoot + '/runtime/edit_table.py'
      await this.python.command([script, this.store.resolve(snapshot), '0', this.store.resolve(staging + '/edit.json'), this.store.resolve(output)])
      const candidate = await this.store.bytes(output)
      await this.prepare(definition, candidate)
      await this.store.replaceSource(filename, revision, candidate)
    } finally { await fs.rm(this.store.resolve(staging), { recursive: true, force: true }) }
  }
  async adopt(legacy: { id: string, name: string, namespace?: string, src: string }): Promise<NodeDefinition> {
    if (!tabularExtension.test(legacy.src)) throw new Error('Dataset source must be a supported tabular format')
    const filename = namedNodeSource(legacy.name)
    if (await this.store.exists(filename)) throw new Error(`Rename "${legacy.name}". Its generated dataset filename is already in use.`)
    const bytes = await this.store.exists(legacy.src) ? await this.store.bytes(legacy.src) : await this.python.legacyBytes(legacy.src)
    const definition = parseDefinition({ version: 1, id: legacy.id, name: legacy.name, namespace: legacy.namespace ?? '', category: 'dataset', prompt: '',
      src: filename + ':main', dataset: { src: legacy.src, sha256: hash(bytes), rows: 0, matrix_port: 'data' },
      inputs: {}, config: {}, defaults: {}, outputs: {}, call_style: 'named', return_style: 'fields' })
    const prepared = await this.prepare(definition, bytes)
    // Workspace sources stay at their existing paths so edits remain observable.
    prepared.definition.dataset!.src = legacy.src
    prepared.definition.namespace = sourceNamespace(legacy.src)
    if (!await this.store.exists(legacy.src)) await this.store.writeBytes(legacy.src, bytes)
    await this.store.writeText(definition.src.split(':')[0], prepared.source)
    await this.store.write(`nodes/${definition.id}.json`, prepared.definition)
    return prepared.definition
  }
  async preview(id: string, limit: number): Promise<{ filename: string, content: string } | undefined> {
    if (!await this.store.exists(`nodes/${id}.json`)) return undefined
    const definition = await resolveSourceFolders(this.store, parseDefinition(await this.store.read(`nodes/${id}.json`)))
    if (!definition.dataset) return undefined
    return { filename: `${definition.dataset.src.split('/').at(-1)}.preview.csv`, content: await this.python.dataset(this.store.resolve(definition.dataset.src), limit) }
  }
}
