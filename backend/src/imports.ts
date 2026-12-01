import { randomUUID } from 'node:crypto'
import { catalogueDefinition } from '../../shared/canvas.js'
import { JsonObject, parseDefinition } from '../../shared/dsl.js'
import { hash, WorkspaceAdapter } from './workspace.js'
import { PythonClient } from './python.js'
import { namedNodeSource } from '../../shared/naming.js'

export class NodeImportUseCase {
  constructor(readonly store: WorkspaceAdapter, readonly python: PythonClient) {}
  async execute(file: { name: string, content: string }): Promise<{ new_node: JsonObject }> {
    if (!file.name.endsWith('.py')) throw new Error('The JSON-only runtime currently imports Python node files')
    const id = randomUUID()
    const name = file.name.replace(/\.py$/, '')
    const relative = namedNodeSource(name)
    if (await this.store.exists(relative)) throw new Error(`Rename "${name}". The generated source filename is already in use.`)
    await this.store.writeText(relative, file.content)
    await this.python.check(this.store.resolve(relative))
    const contract = JSON.parse((await this.python.inspect(this.store.resolve(relative))).trim())
    const definition = parseDefinition({ version: 1, id, name: file.name.replace(/\.py$/, ''), namespace: '', category: 'transformation', prompt: '', src: `${relative}:main`, source_sha256: hash(file.content), ...contract })
    await this.store.write(`nodes/${id}.json`, definition)
    return { new_node: catalogueDefinition(definition) }
  }
}
