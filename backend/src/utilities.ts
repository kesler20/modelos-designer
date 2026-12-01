import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { randomUUID } from 'node:crypto'
import { canonicalJson, GenerationRequest, NodeDefinition, parseDefinition } from '../../shared/dsl.js'
import { catalogueDefinition } from '../../shared/canvas.js'
import { sourceNamespace } from '../../shared/sourceFolders.js'
import { decodePythonSource, PythonClient } from './python.js'
import { hash, WorkspaceAdapter } from './workspace.js'

const settingsFile = 'utilities.json'
const defaultFile = '.modelos/sources/utilities.py'
const emptySource = 'class ModelOSUtilities:\n    pass\n'
type Identity = { id: string, name: string, reviewBaseline?: string }
type Settings = { file: string, identities: Identity[], definitions: NodeDefinition[], revision?: string, errors: Record<string, string> }
type Entry = { code: string, name?: string, migration?: boolean }
type Inspection = { source: string, methods: string[], contracts: Record<string, Partial<NodeDefinition>>, errors: Record<string, string> }

function contract(definition: Partial<NodeDefinition>) {
  const { inputs, outputs, config, defaults, call_style, return_style } = definition
  return canonicalJson({ inputs, outputs, config, defaults, call_style, return_style })
}

export class UtilityUseCase {
  private pending: Promise<unknown> = Promise.resolve()

  constructor(readonly store: WorkspaceAdapter, readonly python: PythonClient) {}

  private serial<T>(action: () => Promise<T>): Promise<T> {
    const result = this.pending.then(action)
    this.pending = result.then(() => undefined, () => undefined)
    return result
  }

  async settings(): Promise<Settings> {
    if (await this.store.exists(settingsFile)) return this.store.read(settingsFile)
    return { file: defaultFile, identities: [], definitions: [], errors: {} }
  }

  private location(file: string): string {
    if (!file.trim() || !/\.py$/i.test(file)) throw new Error('Choose a local Python file ending in .py')
    const target = path.resolve(this.python.projectRoot, file)
    const generated = this.store.resolve('generated')
    if (target.toLowerCase().startsWith(generated.toLowerCase() + path.sep)) throw new Error('Choose a source file outside the generated collection')
    return target
  }

  private async read(file: string): Promise<string | undefined> {
    try { return decodePythonSource(await fs.readFile(this.location(file))) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  private revision(file: string, source?: string): string {
    return hash(canonicalJson([this.location(file), source ?? null]))
  }

  private async inspect(source: string, entries: Entry[] = []): Promise<Inspection> {
    const folder = 'generated/utilities/.inspect-' + randomUUID()
    const request = folder + '/request.json'
    try {
      await this.store.write(request, { source, entries })
      const command = path.join(this.python.runtimeRoot, 'runtime', 'utilities.py')
      return JSON.parse(await this.python.command([command, this.store.resolve(request), this.store.resolve(folder + '/candidate.py')]))
    } catch (error) {
      const message = error instanceof Error ? error.message.trim().split(/\r?\n/).at(-1) : String(error)
      if (message?.startsWith('ModuleNotFoundError:')) {
        throw new Error(message + '. Utility imports must be installed in the modelOS Python environment or defined in the shared file.')
      }
      throw new Error(message || 'Utility source inspection failed')
    } finally {
      await fs.rm(this.store.resolve(folder), { recursive: true, force: true })
    }
  }

  private async prepare(settings: Settings, source: string | undefined, inspected: Inspection, migrated: Identity[] = []): Promise<Settings> {
    const identities = new Map(settings.identities.map(identity => [identity.name,
      { ...identity, reviewBaseline: identity.reviewBaseline ?? settings.revision }]))
    const revision = this.revision(settings.file, source)
    for (const identity of migrated) identities.set(identity.name, { ...identity, reviewBaseline: revision })
    const digest = hash(inspected.source)
    const module = 'generated/utilities/modelos_utilities.py'
    const relativeFile = path.relative(this.store.root, this.location(settings.file)).split(path.sep).join('/')
    const namespace = relativeFile.startsWith('sources/') ? sourceNamespace(relativeFile) : ''
    const definitions = Object.entries(inspected.contracts).map(([name, shape]) => {
      const identity = identities.get(name) ?? { id: randomUUID(), name, reviewBaseline: revision }
      identities.set(name, identity)
      return parseDefinition({ ...shape, version: 1, id: identity.id, name, namespace, category: 'utility',
        prompt: '', src: module + ':ModelOSUtilities.' + name, source_sha256: digest })
    })
    if (definitions.length) {
      if (!await this.store.exists(module)) await this.store.writeText(module, inspected.source)
      else {
        const current = hash(await this.store.bytes(module))
        if (current !== digest) await this.store.replaceSource(module, current, Buffer.from(inspected.source))
      }
    }
    return { file: settings.file, identities: [...identities.values()], definitions,
      revision, errors: inspected.errors }
  }

  private async publish(settings: Settings, source: string | undefined, inspected: Inspection): Promise<Settings> {
    const next = await this.prepare(settings, source, inspected)
    await this.store.write(settingsFile, next)
    return next
  }

  refresh(): Promise<Settings> {
    return this.serial(async () => {
      const settings = await this.settings()
      let source: string | undefined
      try { source = await this.read(settings.file) }
      catch (error) {
        return { ...settings, definitions: [], errors: { ModelOSUtilities: 'Could not read the utility file. ' + String(error) } }
      }
      if (settings.revision === this.revision(settings.file, source) &&
        (!settings.definitions.length || settings.definitions.every(definition => definition.src.startsWith('generated/utilities/modelos_utilities.py:'))
          && await this.store.exists('generated/utilities/modelos_utilities.py'))) return settings
      let inspected: Inspection
      try { inspected = await this.inspect(source ?? emptySource) }
      catch (error) {
        inspected = { source: source ?? emptySource, contracts: {}, methods: [], errors: { ModelOSUtilities: String(error) } }
      }
      return this.publish(settings, source, inspected)
    })
  }

  async status() {
    const settings = await this.refresh()
    return { file: settings.file, revision: settings.revision ?? this.revision(settings.file), errors: settings.errors }
  }

  async editor(id: string) {
    const settings = await this.refresh()
    const node = settings.definitions.find(item => item.id === id)
    if (!node) throw new Error('Utility is unavailable in the configured file')
    const content = await this.read(settings.file)
    if (content === undefined || settings.revision !== this.revision(settings.file, content))
      throw new Error('Utility source changed. Reload the editor.')
    return { name: node.name, filename: settings.file, content, revision: settings.revision, symbol: 'ModelOSUtilities.' + node.name }
  }

  saveEditor(id: string, content: string, revision: string) {
    return this.serial(async () => {
      const settings = await this.settings()
      const node = settings.definitions.find(item => item.id === id)
      const previous = await this.read(settings.file)
      if (!node || revision !== this.revision(settings.file, previous)) throw new Error('Utility source changed. Reload the editor.')
      decodePythonSource(Buffer.from(content))
      const inspected = await this.inspect(content)
      for (const registered of settings.definitions) {
        if (!Object.hasOwn(inspected.contracts, registered.name))
          throw new Error(inspected.errors[registered.name] ?? `Keep the registered utility ${registered.name} in the shared file`)
      }
      await this.commitSource(settings, previous, inspected)
    })
  }

  async sourceStatus() {
    const settings = await this.settings()
    const revision = await this.read(settings.file).then(
      source => source === undefined ? undefined : this.revision(settings.file, source),
      () => undefined,
    )
    return settings.identities.map(({ id, reviewBaseline }) => {
      const available = settings.definitions.some(node => node.id === id)
      return [id, { changed: !revision || revision !== settings.revision || !available,
        revision: available ? revision : undefined, baseline: reviewBaseline ?? settings.revision }] as const
    })
  }

  private async filePreviewRevision(settings: Settings, file: string, source?: string): Promise<string> {
    const current = await this.read(settings.file).then(
      content => this.revision(settings.file, content),
      error => [this.location(settings.file), 'unreadable', (error as NodeJS.ErrnoException).code ?? ''],
    )
    return hash(canonicalJson([current, this.revision(file, source)]))
  }

  previewFile(file: string) {
    return this.serial(async () => {
      const settings = await this.settings()
      const source = await this.read(file)
      const inspected = await this.inspect(source ?? emptySource)
      return { revision: await this.filePreviewRevision(settings, file, source), errors: inspected.errors,
        unavailable: settings.definitions.filter(node => !Object.hasOwn(inspected.contracts, node.name)).map(node => node.name) }
    })
  }

  setFile(file: string, revision: string) {
    return this.serial(async () => {
      const settings = await this.settings()
      const source = await this.read(file)
      if (revision !== await this.filePreviewRevision(settings, file, source)) throw new Error('The utility files changed. Preview the change again.')
      const inspected = await this.inspect(source ?? emptySource)
      if (source !== await this.read(file) || revision !== await this.filePreviewRevision(settings, file, source))
        throw new Error('The utility files changed. Preview the change again.')
      const next = await this.publish({ ...settings, file }, source, inspected)
      return { file, revision: next.revision!, errors: next.errors }
    })
  }

  private async writeSource(file: string, previous: string | undefined, source: string): Promise<void> {
    const target = this.location(file)
    await fs.mkdir(path.dirname(target), { recursive: true })
    const temp = target + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(temp, source, 'utf8')
      if (previous !== await this.read(file)) throw new Error('Utility source changed in your editor. Reload and try again.')
      if (previous === undefined) await fs.link(temp, target)
      else await fs.rename(temp, target)
    } finally {
      await fs.rm(temp, { force: true })
    }
  }

  private async commitSource(settings: Settings, previous: string | undefined, inspected: Inspection, migrated: Identity[] = []): Promise<Settings> {
    const next = await this.prepare(settings, inspected.source, inspected, migrated)
    await this.writeSource(settings.file, previous, inspected.source)
    try {
      await this.store.write(settingsFile, next)
    } catch (error) {
      if (await this.read(settings.file) === inspected.source) {
        if (previous === undefined) await fs.unlink(this.location(settings.file))
        else await this.writeSource(settings.file, inspected.source, previous)
      }
      throw error
    }
    return next
  }

  append(code: string, revision: string) {
    return this.serial(async () => {
      const settings = await this.settings()
      const source = await this.read(settings.file)
      if (revision !== this.revision(settings.file, source)) throw new Error('Utility source changed. Reload and try again.')
      const inspected = await this.inspect(source ?? emptySource, [{ code }])
      const name = inspected.methods[0]
      if (!Object.hasOwn(inspected.contracts, name)) throw new Error(inspected.errors[name] ?? 'Utility signature is invalid')
      const next = await this.commitSource(settings, source, inspected)
      return catalogueDefinition(next.definitions.find(node => node.name === name)!)
    })
  }

  private async migrationCandidates(settings: Settings) {
    const existing = new Set(settings.identities.map(identity => identity.id))
    const requests = await this.store.list<GenerationRequest>('requests', true)
    const candidates: NodeDefinition[] = []
    for (const request of requests) {
      if (request.kind !== 'node' || request.status !== 'ready' || request.draft?.prompt !== 'Import quick_transformation.py'
        || existing.has(request.id) || !await this.store.exists('nodes/' + request.id + '.json')) continue
      const node = parseDefinition(await this.store.read('nodes/' + request.id + '.json'))
      if (node.category === 'transformation') candidates.push(node)
    }
    return candidates.sort((a, b) => a.id.localeCompare(b.id))
  }

  private async migration(names: Record<string, string>, apply: boolean, revision?: string) {
    const settings = await this.settings()
    const source = await this.read(settings.file)
    const currentRevision = this.revision(settings.file, source)
    const candidates = await this.migrationCandidates(settings)
    const selected = candidates.filter(node => Object.hasOwn(names, node.id))
    const entries = []
    const migrated: Identity[] = []
    for (const node of selected) {
      const name = names[node.id]
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Error('Enter a valid public Python method name for ' + node.name)
      const filename = await this.store.sourceLocation(node.src)
      entries.push({ name, code: await this.store.text(filename), migration: true })
      migrated.push({ id: node.id, name })
    }
    let issue: string | undefined
    let inspected: Inspection | undefined
    if (entries.length) {
      try {
        inspected = await this.inspect(source ?? emptySource, entries)
        for (const [index, entry] of entries.entries()) {
          const result = inspected.contracts[entry.name]
          if (!Object.hasOwn(inspected.contracts, entry.name)) throw new Error(inspected.errors[entry.name] ?? 'Invalid method ' + entry.name)
          if (contract(result) !== contract(selected[index])) throw new Error('Migration would change the ports or calling contract of ' + selected[index].name)
          if (settings.identities.some(identity => identity.name === entry.name)) throw new Error('Choose a new name for ' + entry.name + ' to preserve its existing registry identity')
        }
      } catch (error) { issue = error instanceof Error ? error.message : String(error) }
    }
    const previewRevision = hash(canonicalJson([currentRevision, entries, selected]))
    if (apply) {
      if (revision !== previewRevision) throw new Error('A migration source changed. Preview migration again.')
      if (issue || !inspected || selected.length !== Object.keys(names).length) throw new Error(issue ?? 'Select existing quick transformations to migrate')
      await this.commitSource(settings, source, inspected, migrated)
    }
    return { revision: previewRevision, issue, candidates: candidates.map(node => ({ id: node.id, name: node.name,
      suggestedName: node.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(?=\d)/, 'utility_') || 'utility' })) }
  }

  previewMigration(names: Record<string, string>) { return this.serial(() => this.migration(names, false)) }
  applyMigration(names: Record<string, string>, revision: string) { return this.serial(() => this.migration(names, true, revision)) }
}
