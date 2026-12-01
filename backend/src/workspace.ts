import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { canonicalJson, JsonValue } from '../../shared/dsl.js'

export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
export async function replaceFile(target: string, revision: string, content: Buffer): Promise<void> {
  const temporary = target + '.' + randomUUID() + '.tmp'
  try {
    await fs.writeFile(temporary, content)
    if (hash(await fs.readFile(target)) !== revision) throw new Error('Source changed on disk. Reload before saving.')
    await fs.rename(temporary, target)
  } finally { await fs.rm(temporary, { force: true }) }
}

export class WorkspaceAdapter {
  readonly root: string
  private writes = new Map<string, Promise<void>>()
  constructor(projectRoot: string) { this.root = path.resolve(projectRoot, '.modelos') }
  resolve(relative: string): string {
    const resolved = path.resolve(this.root, relative)
    if (resolved === this.root || !resolved.startsWith(this.root + path.sep)) throw new Error('Path must stay inside .modelos')
    return resolved
  }
  async read<T>(relative: string): Promise<T> { return JSON.parse(await fs.readFile(this.resolve(relative), 'utf8')) as T }
  async exists(relative: string): Promise<boolean> {
    try { await fs.access(this.resolve(relative)); return true } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }
  async write(relative: string, value: unknown): Promise<void> {
    const target = this.resolve(relative)
    const previous = this.writes.get(target) ?? Promise.resolve()
    const write = previous.then(async () => {
      await fs.mkdir(path.dirname(target), { recursive: true })
      const temp = `${target}.${randomUUID()}.tmp`
      await fs.writeFile(temp, JSON.stringify(value, null, 2) + '\n', 'utf8')
      // Windows cloud-folder readers can briefly deny replacement even after closing a file.
      for (let attempt = 0; ; attempt++) {
        try { await fs.rename(temp, target); break } catch (error) {
          if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '') || attempt >= 15) throw error
          await new Promise(resolve => setTimeout(resolve, Math.min(10 * 2 ** attempt, 200)))
        }
      }
    })
    // A failed write reaches its caller but must not poison later writes to the same document.
    const settled = write.then(() => undefined, () => undefined)
    this.writes.set(target, settled)
    try { await write } finally { if (this.writes.get(target) === settled) this.writes.delete(target) }
  }
  async list<T>(folder: string, nested = false): Promise<T[]> {
    await fs.mkdir(this.resolve(folder), { recursive: true })
    const entries = await fs.readdir(this.resolve(folder), { withFileTypes: true })
    const files = entries.filter(entry => nested ? entry.isDirectory() && !entry.name.startsWith('.') : entry.name.endsWith('.json'))
    return Promise.all(files.map(entry => this.read<T>(`${folder}/${entry.name}${nested ? '/request.json' : ''}`)))
  }
  async text(relative: string): Promise<string> { return fs.readFile(this.resolve(relative), 'utf8') }
  async sourceLocation(reference: string): Promise<string> {
    const source = reference.replace(/:(main|execute)$/, '').replace(/\\/g, '/')
    if (await this.exists(source)) return source
    const root = ['generated/nodes/', 'generated/datasets/'].find(prefix => source.startsWith(prefix))?.slice(0, -1) ?? source.split('/')[0]
    const matches: string[] = []
    const visit = async (folder: string): Promise<void> => {
      if (!await this.exists(folder)) return
      for (const entry of await fs.readdir(this.resolve(folder), { withFileTypes: true })) {
        if (entry.isDirectory()) await visit(`${folder}/${entry.name}`)
        else if (entry.isFile() && entry.name === path.posix.basename(source)) matches.push(`${folder}/${entry.name}`)
      }
    }
    await visit(root)
    if (matches.length > 1) throw new Error(`Source ${source} has several matching files. Keep its filename unique within ${root}`)
    return matches[0] ?? source
  }
  async bytes(relative: string): Promise<Buffer> { return fs.readFile(this.resolve(relative)) }
  replaceSource(relative: string, revision: string, content: Buffer): Promise<void> {
    return replaceFile(this.resolve(relative), revision, content)
  }
  async writeBytes(relative: string, content: Buffer): Promise<void> {
    const target = this.resolve(relative)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, content)
  }
  async writeText(relative: string, content: string): Promise<void> {
    const target = this.resolve(relative)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, content, 'utf8')
  }
  fingerprint(value: JsonValue): string { return hash(canonicalJson(value)) }
}
