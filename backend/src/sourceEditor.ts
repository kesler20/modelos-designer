import * as fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { parseDefinition } from '../../shared/dsl.js'
import { GenerationUseCase } from './generation.js'
import { resolveSourceFolders } from './sourceFolders.js'
import { TableEdit } from './datasets.js'
import { hash, replaceFile } from './workspace.js'
import { decodePythonSource } from './python.js'

export class SourceEditor {
  private pending: Promise<unknown> = Promise.resolve()
  constructor(readonly generation: GenerationUseCase) {}

  private assertId(id: string) {
    if (!/^[a-zA-Z0-9_.-]+$/.test(id) || id === '.' || id === '..') throw new Error('Invalid node ID')
  }

  private async legacyPython(id: string) {
    this.assertId(id)
    const store = this.generation.store
    if (await store.exists('nodes/' + id + '.json') || !await store.exists('legacy/node_registry/' + id + '.json')) return undefined
    const { name, src } = await store.read<{ name: string, src: string }>('legacy/node_registry/' + id + '.json')
    if (!/\.py(?::(?:main|execute))?$/i.test(src)) return undefined
    const [filename, symbol = 'main'] = src.split(':')
    const file = await store.exists(filename) ? store.resolve(filename) : this.generation.python.legacySourcePath(src)
    return { name, filename, file, symbol }
  }

  private async definition(id: string) {
    this.assertId(id)
    const utilities = await this.generation.utilities.refresh()
    const utility = utilities.definitions.find(node => node.id === id)
    if (utility) return utility
    if (utilities.identities.some(item => item.id === id)) throw new Error('This utility is unavailable in the configured file')
    const store = this.generation.store
    if (!await store.exists('nodes/' + id + '.json')) await this.generation.inspectNode(id)
    return resolveSourceFolders(store, parseDefinition(await store.read('nodes/' + id + '.json')))
  }

  async read(id: string, limit: number, offset: number) {
    const legacy = await this.legacyPython(id)
    if (legacy) {
      const bytes = await fs.readFile(legacy.file)
      return { kind: 'code', name: legacy.name, filename: legacy.filename, symbol: legacy.symbol,
        content: decodePythonSource(bytes), revision: hash(bytes) }
    }
    const node = await this.definition(id)
    if (node.dataset) return { kind: 'table', name: node.name, ...await this.generation.datasets.editor(node, limit, offset) }
    if (node.category === 'utility') return { kind: 'code', ...await this.generation.utilities.editor(id) }
    if (node.category === 'package') throw new Error('Open the inner canvas to edit a package')
    const [filename, symbol] = node.src.split(':')
    const bytes = await this.generation.store.bytes(filename)
    const content = decodePythonSource(bytes)
    return { kind: 'code', name: node.name, filename, symbol, content, revision: hash(bytes) }
  }


  async documentation(id: string) {
    const legacy = await this.legacyPython(id)
    if (legacy) return this.readDocstring(legacy.file, legacy.symbol)
    const node = await this.definition(id)
    const [filename, symbol] = node.src.split(':')
    if (node.category === 'package') {
      const source = await this.generation.packages.read(id)
      return { description: source.description || 'Run the packaged workflow with its exposed inputs and return its selected outputs. Side effects depend on the nodes inside the package.' }
    }
    return this.readDocstring(this.generation.store.resolve(filename), symbol ?? 'main')
  }

  private async readDocstring(file: string, symbol: string) {
    const program = `import ast, pathlib, sys
tree = ast.parse(pathlib.Path(sys.argv[1]).read_bytes())
scope = tree.body
parts = sys.argv[2].split(".")
if len(parts) == 2:
    scope = next(node.body for node in scope if isinstance(node, ast.ClassDef) and node.name == parts[0])
function = next(node for node in scope if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == parts[-1])
print(ast.get_docstring(function) or "")`
    return { description: (await this.generation.python.command(['-c', program, file, symbol])).trim() }
  }

  save(id: string, revision: string, edit: { kind: 'code', content: string } | ({ kind: 'table' } & TableEdit)) {
    const result = this.pending.then(async () => {
      const legacy = await this.legacyPython(id)
      if (legacy) {
        if (edit.kind !== 'code') throw new Error('The source type changed. Reload the editor.')
        return this.savePython(legacy.file, revision, edit.content, legacy.symbol === 'execute', true)
      }
      const node = await this.definition(id)
      if (edit.kind === 'table' && node.dataset) {
        await this.generation.datasets.saveEditor(node, revision, edit)
        return
      }
      if (edit.kind !== 'code' || node.dataset || node.category === 'package') throw new Error('The source type changed. Reload the editor.')
      if (node.category === 'utility') return this.generation.utilities.saveEditor(id, edit.content, revision)
      const filename = node.src.split(':')[0]
      return this.savePython(this.generation.store.resolve(filename), revision, edit.content, node.src.endsWith(':execute'))
    })
    this.pending = result.then(() => undefined, () => undefined)
    return result
  }

  private async savePython(file: string, revision: string, content: string, structured: boolean, legacy = false) {
    const { store, python } = this.generation
    decodePythonSource(await fs.readFile(file))
    decodePythonSource(Buffer.from(content))
    const folder = 'requests/.edit-source-' + randomUUID()
    const candidate = folder + '/candidate.py'
    try {
      await store.writeText(candidate, content)
      await python.check(store.resolve(candidate), structured ? 'legacy' : 'node')
      if (!legacy) await python.inspect(store.resolve(candidate), structured ? 'execute' : 'main')
      await replaceFile(file, revision, Buffer.from(content))
    } finally { await fs.rm(store.resolve(folder), { recursive: true, force: true }) }
  }
}
