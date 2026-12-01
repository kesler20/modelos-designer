import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { z } from 'zod'
import type { SchemaDesign, SchemaDesignSummary, SqlDialect } from '../../shared/relational.types.js'
import { renderRelationalSql } from '../../shared/renderRelationalSql.js'
import { validateRelational } from '../../shared/validateRelational.js'
import type { WorkspaceAdapter } from './workspace.js'

const dialects = { postgresql: renderRelationalSql } satisfies Record<SqlDialect, (document: unknown) => string>
const schemaId = z.string().uuid()
const schemaDirectory = 'schemas'
const namespaceSchema = z.string().refine(namespace => namespace === '' || namespace.split('/').every(part =>
  part.length > 0 && part === part.trim() && !part.endsWith('.') && !/[<>:"\\|?*\x00-\x1f]/.test(part) &&
  !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)
), 'Use folder names separated by / for the schema namespace')
const draftSchema = z.object({ name: z.string().trim().min(1), document: z.unknown(), namespace: namespaceSchema.optional() }).strict()
type StoredSchema = Omit<SchemaDesign, 'namespace'>
type SchemaFile = { id: string; file: string; namespace: string }

export const compileSchemaRequest = z.object({
  document: z.unknown(),
  dialect: z.literal('postgresql'),
}).strict()

export function compileSchema(document: unknown, dialect: SqlDialect): { sql: string } {
  return { sql: dialects[dialect](document) }
}

export class SchemaDesignUseCase {
  private readonly mutations = new Map<string, Promise<void>>()

  constructor(private readonly workspace: WorkspaceAdapter) {}

  async list(): Promise<{ schemas: SchemaDesignSummary[] }> {
    const files = await this.catalogue()
    const schemas = await Promise.all([...files.values()].map(async file => {
      const { id, name, namespace } = await this.readFile(file)
      return { id, name, namespace }
    }))
    schemas.sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    return { schemas }
  }

  async read(id: string): Promise<SchemaDesign> {
    return this.readFile(await this.find(id))
  }

  async create(value: unknown): Promise<SchemaDesign> {
    const { name, document: draft, namespace = '' } = draftSchema.parse(value)
    const document = validateRelational(draft)
    const id = randomUUID()
    const actualNamespace = await this.ensureNamespace(namespace)
    const file = [schemaDirectory, actualNamespace, `${id}.json`].filter(Boolean).join('/')
    return this.save({ id, namespace: actualNamespace, file }, { id, name, document })
  }

  async update(id: string, value: unknown): Promise<SchemaDesign> {
    const key = schemaId.parse(id).toLowerCase()
    const { name, document: draft, namespace } = draftSchema.parse(value)
    const document = validateRelational(draft)
    return this.mutate(key, async () => {
      const file = await this.find(key)
      if (namespace !== undefined && namespace !== file.namespace) throw new Error('Move the schema file to change its namespace')
      return this.save(file, { id: file.id, name, document })
    })
  }

  async delete(id: string): Promise<{ deleted: true }> {
    const key = schemaId.parse(id).toLowerCase()
    return this.mutate(key, async () => {
      const file = await this.find(key)
      await fs.unlink(this.workspace.resolve(file.file))
      return { deleted: true }
    })
  }

  private async mutate<T>(id: string, action: () => Promise<T>): Promise<T> {
    const previous = this.mutations.get(id) ?? Promise.resolve()
    const result = previous.then(action)
    const settled = result.then(() => undefined, () => undefined)
    this.mutations.set(id, settled)
    try { return await result }
    finally { if (this.mutations.get(id) === settled) this.mutations.delete(id) }
  }

  private async save(file: SchemaFile, design: StoredSchema): Promise<SchemaDesign> {
    await this.workspace.write(file.file, design)
    return { ...design, namespace: file.namespace }
  }

  private async readFile(file: SchemaFile): Promise<SchemaDesign> {
    const { id, name, document } = await this.workspace.read<StoredSchema>(file.file)
    if (schemaId.parse(id).toLowerCase() !== file.id) throw new Error(`Schema ID does not match its filename in ${file.file}`)
    return { id: file.id, name, document, namespace: file.namespace }
  }

  private async find(id: string): Promise<SchemaFile> {
    const file = (await this.catalogue()).get(schemaId.parse(id).toLowerCase())
    if (!file) throw Object.assign(new Error('Schema design not found'), { status: 404 })
    return file
  }

  private async catalogue(): Promise<Map<string, SchemaFile>> {
    const files = new Map<string, SchemaFile>()
    const visit = async (folder: string, namespace: string): Promise<void> => {
      for (const entry of await fs.readdir(this.workspace.resolve(folder), { withFileTypes: true })) {
        const file = `${folder}/${entry.name}`
        if (entry.isDirectory()) {
          await visit(file, namespace ? `${namespace}/${entry.name}` : entry.name)
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
          const id = schemaId.safeParse(entry.name.slice(0, -5).toLowerCase())
          if (!id.success) continue
          const duplicate = files.get(id.data)
          if (duplicate) throw new Error(`Schema ${entry.name} is present in both ${duplicate.file} and ${file}`)
          files.set(id.data, { id: id.data, file, namespace })
        }
      }
    }
    if (await this.isDirectory(schemaDirectory)) await visit(schemaDirectory, '')
    return files
  }

  private async ensureNamespace(namespace: string): Promise<string> {
    let folder = schemaDirectory
    await this.ensureDirectory(folder)
    for (const part of namespace ? namespace.split('/') : []) {
      folder += `/${part}`
      await this.ensureDirectory(folder)
    }
    const root = await fs.realpath(this.workspace.resolve(schemaDirectory))
    const actual = await fs.realpath(this.workspace.resolve(folder))
    return path.relative(root, actual).split(path.sep).join('/')
  }

  private async ensureDirectory(folder: string): Promise<void> {
    try { await fs.mkdir(this.workspace.resolve(folder), { recursive: folder === schemaDirectory }) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
    if (!await this.isDirectory(folder)) throw new Error(`Schema namespace must be a local folder: ${folder}`)
  }

  private async isDirectory(folder: string): Promise<boolean> {
    try {
      if (!(await fs.lstat(this.workspace.resolve(folder))).isDirectory()) throw new Error(`Schema namespace must be a local folder: ${folder}`)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }
}
