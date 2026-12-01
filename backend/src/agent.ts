import * as path from 'node:path'
import * as fs from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { GenerationRequest } from '../../shared/dsl.js'
import { WorkspaceAdapter } from './workspace.js'
import { PythonClient } from './python.js'
import { GenerationUseCase } from './generation.js'
import { projectRoot as root, pythonExecutable, prefectUrl } from './config.js'

const provider = process.argv[2] ?? 'codex'
if (!['codex', 'claude'].includes(provider)) throw new Error('Select codex or claude')
const store = new WorkspaceAdapter(root)
const python = new PythonClient(pythonExecutable, root, prefectUrl)
const generation = new GenerationUseCase(store, python)

async function generate(request: GenerationRequest): Promise<void> {
  const instructions = await store.text('instructions.md')
  const sources = Object.fromEntries(await Promise.all((request.definitions ?? []).map(async definition => [definition.src, await store.text(definition.src.split(':')[0])])))
  const prompt = `${instructions}\n\nGenerate a proposal for this request. Return only the proposal JSON.\n${JSON.stringify(request)}\nReferenced module sources\n${JSON.stringify(sources)}`
  const responsePath = store.resolve(`requests/${request.id}/response.json`)
  const args = provider === 'codex'
    ? ['exec', '--ignore-user-config', '--sandbox', 'read-only', '--output-last-message', responsePath, '-']
    : ['--print', '--output-format', 'json', '--tools', '']
  // Invoke the Node entrypoint rather than a Windows shell shim, preserving arguments as data.
  const executable = provider === 'codex' && process.platform === 'win32' ? process.execPath : provider
  if (provider === 'codex' && process.platform === 'win32') args.unshift(path.join(process.env.APPDATA!, 'npm/node_modules/@openai/codex/bin/codex.js'))
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn(executable, args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], timeout: 300000 })
    let result = ''
    let errors = ''
    child.stdout.on('data', chunk => { result += String(chunk) })
    child.stderr.on('data', chunk => { errors = (errors + String(chunk)).slice(-12000) })
    child.on('error', reject)
    child.on('close', code => {
      if (code === 0) resolve(result)
      else {
        const detail = errors.split('\n').filter(line => /^ERROR:|^Error:/i.test(line)).at(-1)
        reject(new Error(detail ?? `Agent exited with ${code}. ${errors.slice(-1000)}`))
      }
    })
    child.stdin.end(prompt)
  })
  const response = provider === 'codex' ? JSON.parse(await fs.readFile(responsePath, 'utf8')) : JSON.parse(JSON.parse(output).result)
  if (response && typeof response === 'object' && typeof response.error === 'string') throw new Error(response.error)
  await generation.submit(request.id, response)
}

console.log(`Watching ${store.root}/requests using ${provider}`)
while (true) {
  const requests = await store.list<GenerationRequest>('requests', true)
  const request = requests.find(candidate => candidate.kind === 'node' && candidate.status === 'queued')
  if (request) {
    try {
      await generation.claim(request.id)
      console.log('Generating', request.id)
      await generate(request)
      console.log('Proposal ready', request.id)
    } catch (error) {
      if (!['EEXIST', 'ECLAIMED'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        console.error('Generation failed', request.id, error)
        await generation.fail(request.id, error)
      }
    }
  }
  await new Promise(resolve => setTimeout(resolve, 1000))
}
