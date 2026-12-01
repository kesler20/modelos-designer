import { build as buildUI } from '../frontend/node_modules/vite/dist/node/index.js'
import { build } from 'esbuild'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
const output = 'modelos_designer/assets'
process.chdir('frontend')
await buildUI({build:{outDir:'../modelos_designer/assets/web',emptyOutDir:true}})
process.chdir('..')
await mkdir(output, {recursive:true})
await build({entryPoints:['scripts/designer-contract.ts'], bundle:true, format:'iife', globalName:'contract', platform:'browser', outfile:output+'/contract.js', legalComments:'inline'})

// Ship the full licence texts for dependencies installed by the locked frontend and backend builds.
const notices = new Map()
for (const base of ['frontend/node_modules/.pnpm','node_modules/.pnpm']) {
  for (const entry of await readdir(base)) {
    if (!entry.includes('@')) continue
    const packageName = entry.split('@', entry.startsWith('@') ? 3 : 1).slice(entry.startsWith('@') ? 1 : 0)[0]
    const name = (entry.startsWith('@') ? '@' : '') + packageName.replace('+','/')
    const folder = path.join(base,entry,'node_modules',name)
    let files
    try {files = await readdir(folder)} catch (error) {if (error.code==='ENOENT') continue; throw error}
    for (const file of files.filter(f=>/^(licen[sc]e|notice|copying)(\.|$)/i.test(f))) {
      const body = await readFile(path.join(folder,file),'utf8')
      notices.set(name+' '+file+'\n'+body, true)
    }
  }
}
await writeFile(output+'/THIRD-PARTY-NOTICES.txt',[...notices.keys()].sort().join('\n\n'))
