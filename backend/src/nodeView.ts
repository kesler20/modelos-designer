const escapeHtml = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)

/** Render registered source as escaped code or a table, without running page scripts. */
export function nodeView(name: string, filename: string, content: string, limit = 100): string {
  let body: string
  if (/\.(csv|tsv)$/i.test(filename)) {
    const separator = filename.endsWith('.tsv') ? '\t' : ','
    const rows: string[][] = []
    let row: string[] = [], field = '', quoted = false
    for (let index = 0; index < content.length; index++) {
      const character = content[index]
      if (character === '"') {
        if (quoted && content[index + 1] === '"') { field += '"'; index++ }
        else quoted = !quoted
      } else if (!quoted && (character === separator || character === '\n')) {
        row.push(field.replace(/\r$/, '')); field = ''
        if (character === '\n') { rows.push(row); row = [] }
      } else field += character
    }
    if (quoted) throw new Error('The data file contains an unclosed quoted field')
    if (field || row.length) rows.push([...row, field.replace(/\r$/, '')])
    body = `<table>${rows.slice(0, limit + 1).map((values, index) => `<tr>${values.map(value => `<${index ? 'td' : 'th'}>${escapeHtml(value)}</${index ? 'td' : 'th'}>`).join('')}</tr>`).join('')}</table>`
  } else if (/\.json$/i.test(filename)) {
    const value = JSON.parse(content)
    if (Array.isArray(value) && value.every(row => row && typeof row === 'object' && !Array.isArray(row))) {
      const columns = [...new Set(value.slice(0, limit).flatMap(row => Object.keys(row)))]
      body = `<table><tr>${columns.map(column => `<th>${escapeHtml(column)}</th>`).join('')}</tr>${value.slice(0, limit).map(row => `<tr>${columns.map(column => `<td>${escapeHtml(typeof row[column] === 'object' ? JSON.stringify(row[column]) : row[column])}</td>`).join('')}</tr>`).join('')}</table>`
    } else body = `<pre>${escapeHtml(JSON.stringify(Array.isArray(value) ? value.slice(0, limit) : value, null, 2))}</pre>`
  } else body = `<pre>${escapeHtml(content)}</pre>`
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(name)}</title><style>body{font:15px system-ui;margin:40px;color:#1d2644;background:#f7fbfd}h1{font-size:22px}pre,table{background:white;padding:24px;border:1px solid #dce4eb;border-radius:12px}pre{white-space:pre-wrap}table{border-collapse:collapse}th,td{padding:12px 18px;border:1px solid #dce4eb;text-align:left}</style><h1>${escapeHtml(name)}</h1><p>${escapeHtml(filename)}</p>${/\.(csv|tsv|json)$/i.test(filename) ? `<p>Preview limited to the first ${limit} rows.</p>` : ""}${body}</html>`
}
