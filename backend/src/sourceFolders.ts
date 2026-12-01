import { NodeDefinition, parseDefinition } from '../../shared/dsl.js'
import { sourceNamespace } from '../../shared/sourceFolders.js'
import { WorkspaceAdapter } from './workspace.js'

export function validateSourcePath(store: WorkspaceAdapter, source: string, dataset = false): string {
  store.resolve(source)
  if (source.includes('\\') || source.split('/').some(part => ['', '.', '..'].includes(part))
    || !source.startsWith('sources/') && !source.startsWith(dataset ? 'generated/datasets/' : 'generated/nodes/')
    || !dataset && !source.endsWith('.py')) throw new Error('Source paths must be normalized files under sources/ or their generated source collection')
  return source
}

/** Resolve moved files by their stable filename without searching generated build snapshots. */
export async function resolveSourceFolders(store: WorkspaceAdapter, definition: NodeDefinition): Promise<NodeDefinition> {
  const source = await store.sourceLocation(definition.src)
  const dataset = definition.dataset ? { ...definition.dataset, src: await store.sourceLocation(definition.dataset.src) } : undefined
  return parseDefinition({ ...definition, src: definition.category === 'package' ? source : `${source}:${definition.src.split(':').at(-1)}`, namespace: sourceNamespace(dataset?.src ?? source), ...(dataset ? { dataset } : {}) })
}
