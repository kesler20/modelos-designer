export function isSourceReference(reference: unknown): reference is string {
  if (typeof reference !== 'string' || reference !== reference.trim() || /[\x00-\x1f"<>|?*]/.test(reference)) return false
  const source = reference.replace(/^[a-z]:[/\\]/i, '/')
  return /^[^:]+\.[a-z\d]+(?::[a-z_]\w*(?:\.[a-z_]\w*)*)?$/i.test(source)
}

/** Source collection roots are storage details, while their subfolders form library namespaces. */
export function sourceNamespace(reference: string): string {
  if (!isSourceReference(reference)) return ''
  const source = reference.replace(/:(main|execute)$/, '').replace(/\\/g, '/').replace(/^\.modelos\//, '')
  const roots = ['generated/nodes/', 'generated/datasets/', 'sources/', 'src/']
  const root = roots.find(prefix => source.startsWith(prefix))
  const relative = root ? source.slice(root.length) : source
  return relative.split('/').slice(0, -1).join('/')
}
