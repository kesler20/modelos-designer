import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { canvasToWorkflow, catalogueDefinition, LegacyCanvas, workflowToCanvas } from '../../shared/canvas.js'
import { JsonObject, LegacyCatalogueRecordSchema, NodeDefinition, SourceReferenceSchema, Workflow, parseDefinition } from '../../shared/dsl.js'
import { hash, WorkspaceAdapter } from './workspace.js'
import { sourceNamespace } from '../../shared/sourceFolders.js'
import { resolveSourceFolders } from './sourceFolders.js'
import { UtilityUseCase } from './utilities.js'

/** The old file transport is translated here, while canonical workflows remain the saved design. */
export class CanvasUseCase {
  constructor(readonly store: WorkspaceAdapter, readonly utilities?: UtilityUseCase) {}
  private async legacyCatalogue(folder: string) {
    return (await this.store.list<unknown>(`legacy/${folder}`)).flatMap(value => {
      const record = LegacyCatalogueRecordSchema.safeParse(value)
      return record.success ? [{ ...record.data, namespace: sourceNamespace(record.data.src) }] : []
    })
  }
  private async canvas(workflow: Workflow): Promise<LegacyCanvas> {
    const definitions = (await this.store.list<unknown>('nodes')).map(parseDefinition)
    return { ...workflowToCanvas(workflow, definitions), workflow_id: workflow.id, workflow_script: workflow.src }
  }
  async bootstrap(projectRoot: string): Promise<void> {
    if (await this.store.exists('legacy/imported.json')) return
    for (const folder of ['Canvas', 'node_registry', 'Package']) {
      const source = path.join(projectRoot, '.runtime/original-backend/@db', folder)
      let files: string[]
      try { files = await fs.readdir(source) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw error
      }
      for (const filename of files.filter(file => file.endsWith('.json'))) {
        const value = JSON.parse(await fs.readFile(path.join(source, filename), 'utf8'))
        if (folder === 'Canvas') await this.saveCanvas(value, filename)
        else {
          const record = LegacyCatalogueRecordSchema.safeParse(value)
          if (!record.success || (folder === 'node_registry' && filename !== record.data.id + '.json')) {
            console.warn('Skipped invalid legacy catalogue record', folder, filename)
            continue
          }
          await this.store.write(`legacy/${folder}/${filename}`, { ...record.data, namespace: sourceNamespace(record.data.src) })
        }
      }
    }
    await this.store.write('legacy/imported.json', { imported_at: new Date().toISOString() })
  }
  async saveCanvas(canvas: LegacyCanvas, filename: string): Promise<Workflow> {
    const existing = typeof canvas.workflow_id === 'string' ? undefined
      : (await this.store.list<Workflow>('workflows')).find(workflow => workflow.ui.legacy_filename === filename || workflow.name === canvas.name)
    const id = typeof canvas.workflow_id === 'string' ? canvas.workflow_id : existing?.id ?? `wf-${hash(filename).slice(0, 24)}`
    const workflow = canvasToWorkflow(canvas, id)
    workflow.ui.legacy_filename = filename
    await this.store.write(`workflows/${id}.json`, workflow)
    return workflow
  }
  async list(folder: string): Promise<unknown[]> {
    if (folder === 'Canvas') return Promise.all((await this.store.list<Workflow>('workflows')).map(workflow => this.canvas(workflow)))
    if (folder === 'node_registry') {
      const utilities = await this.utilities?.refresh()
      const utilityIds = new Set(utilities?.identities.map(item => item.id))
      const legacy = await this.legacyCatalogue(folder)
      const canonical = await Promise.all((await this.store.list<NodeDefinition>('nodes')).filter(node => !utilityIds.has(node.id))
        .map(async value => catalogueDefinition(await resolveSourceFolders(this.store, parseDefinition(value)))))
      const reusable = legacy.filter(node => !utilityIds.has(node.id))
      return [...new Map([...reusable,
        ...canonical, ...(utilities?.definitions.map(catalogueDefinition) ?? [])].map(node => [node.id, node])).values()]
    }
    if (folder === 'Package') return this.legacyCatalogue(folder)
    throw new Error('Unsupported file collection')
  }
  async read(folder: string, filename: string): Promise<unknown> {
    if (folder === 'Canvas') {
      const workflows = await this.store.list<Workflow>('workflows')
      const workflow = workflows.find(item => item.ui.legacy_filename === filename || `${item.name}.json` === filename)
      if (!workflow) throw Object.assign(new Error('Canvas not found'), { status: 404 })
      return this.canvas(workflow)
    }
    if (folder === 'node_registry') {
      const id = filename.replace(/\.json$/, '')
      const utilities = await this.utilities?.refresh()
      const utility = utilities?.definitions.find(node => node.id === id)
      if (utility) return catalogueDefinition(utility)
      if (utilities?.identities.some(item => item.id === id)) throw new Error('This utility is unavailable in the configured file')
      if (await this.store.exists(`nodes/${id}.json`)) return catalogueDefinition(await resolveSourceFolders(this.store, parseDefinition(await this.store.read(`nodes/${id}.json`))))
    }
    if (!['node_registry', 'Package'].includes(folder)) throw new Error('Unsupported file collection')
    const record = LegacyCatalogueRecordSchema.safeParse(await this.store.read<unknown>(`legacy/${folder}/${filename}`))
    if (!record.success) throw Object.assign(new Error('Invalid legacy catalogue entry'), { status: 404 })
    return { ...record.data, namespace: sourceNamespace(record.data.src) }
  }
  async write(folder: string, filename: string, value: JsonObject): Promise<void> {
    if (path.basename(filename) !== filename || filename.includes('\\') || !filename.endsWith('.json')) throw new Error('Use a JSON filename without directory segments')
    if (folder === 'Canvas') { await this.saveCanvas(value as LegacyCanvas, filename); return }
    if (!['node_registry', 'Package'].includes(folder)) throw new Error('Unsupported file collection')
    const id = filename.replace(/\.json$/, '')
    if (folder === 'node_registry' && await this.store.exists(`nodes/${id}.json`)) {
      if (value.src !== undefined) SourceReferenceSchema.parse(value.src)
      const current = await this.store.read<NodeDefinition>(`nodes/${id}.json`)
      const definition = await resolveSourceFolders(this.store, parseDefinition({ ...current, name: value.name }))
      await this.store.write(`nodes/${id}.json`, definition)
      return
    }
    const record = LegacyCatalogueRecordSchema.parse(value)
    if (folder === 'node_registry' && record.id !== id) throw new Error('Catalogue ID must match its filename')
    await this.store.write(`legacy/${folder}/${filename}`, { ...record, namespace: sourceNamespace(record.src) })
  }
  async remove(folder: string, filename: string): Promise<void> {
    if (folder === 'Canvas') {
      const workflows = await this.store.list<Workflow>('workflows')
      const current = workflows.find(item => item.ui.legacy_filename === filename || `${item.name}.json` === filename)
      if (!current) throw new Error('Canvas not found')
      await fs.unlink(this.store.resolve(`workflows/${current.id}.json`))
      return
    }
    if (!['node_registry', 'Package'].includes(folder)) throw new Error('Unsupported file collection')
    const id = filename.replace(/\.json$/, '')
    const resource = folder === 'node_registry' && await this.store.exists(`nodes/${id}.json`)
      ? `nodes/${id}.json` : `legacy/${folder}/${filename}`
    await fs.unlink(this.store.resolve(resource))
  }
}
