import { spawn, ChildProcess } from 'node:child_process'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as promises from 'node:fs/promises'

export function decodePythonSource(bytes: Buffer): string {
  let content: string
  try { content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { throw new Error('Convert this Python file to UTF-8 before editing it here.') }
  const encoding = content.split(/\r?\n/, 2).map(line => line.match(/^\s*#.*?coding[:=]\s*([-\w.]+)/i)?.[1]).find(Boolean)
  if (encoding && !/^utf[-_]?8(?:[-_]sig)?$/i.test(encoding)) throw new Error('Convert the Python encoding declaration to UTF-8 before editing this file.')
  return content
}

export class PythonClient {
  constructor(readonly executable: string, readonly projectRoot: string, readonly prefectUrl: string, readonly runtimeRoot = process.cwd()) {}
  command(args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.executable, args, { cwd: this.projectRoot, windowsHide: true,
        env: { ...process.env, PREFECT_API_URL: this.prefectUrl, PYTHONUTF8: '1' } })
      let output = ''
      let errors = ''
      child.stdout.on('data', chunk => { output += String(chunk) })
      child.stderr.on('data', chunk => { errors += String(chunk) })
      child.on('error', reject)
      child.on('close', code => code === 0 ? resolve(output) : reject(new Error(errors || output || `Python exited with ${code}`)))
    })
  }
  check(file: string, kind: 'node' | 'workflow' | 'legacy' = 'node', requireDocumentation = false): Promise<string> {
    const program = `import ast,pathlib,sys
tree=ast.parse(pathlib.Path(sys.argv[1]).read_bytes())
symbol="main" if sys.argv[2] == "node" else "execute"
functions=[node for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == symbol]
if len(functions) != 1:
    raise ValueError("Expected one " + symbol + " entrypoint")
if sys.argv[3] == "true" and not ast.get_docstring(functions[0]):
    raise ValueError("Add a NumPy docstring to " + symbol)
expected=["ctx"] if sys.argv[2] == "workflow" else ["inputs", "config"]
if sys.argv[2] != "node" and ([arg.arg for arg in functions[0].args.args] != expected or functions[0].args.posonlyargs or functions[0].args.kwonlyargs or functions[0].args.vararg or functions[0].args.kwarg):
    raise ValueError("Expected execute(" + ", ".join(expected) + ") entrypoint")
if sys.argv[2] == "workflow" and isinstance(functions[0], ast.AsyncFunctionDef):
    raise ValueError("The workflow entrypoint must be synchronous")`
    return this.command(['-c', program, file, kind, String(requireDocumentation)])
  }
  legacySourcePath(reference: string, pythonOnly = true): string {
    const root = path.resolve(this.projectRoot, '.runtime/original-backend')
    const source = path.resolve(root, reference.split(':')[0])
    if (!source.startsWith(root + path.sep) || (pythonOnly && !source.endsWith('.py'))) throw new Error('This legacy source needs a JSON-producing Python node before it can run')
    return source
  }
  async legacySource(reference: string, pythonOnly = true): Promise<string> {
    return promises.readFile(this.legacySourcePath(reference, pythonOnly), 'utf8')
  }
  async legacyBytes(reference: string): Promise<Buffer> {
    const root = path.resolve(this.projectRoot, '.runtime/original-backend')
    const source = path.resolve(root, reference)
    if (!source.startsWith(root + path.sep)) throw new Error('Legacy source must stay inside its workspace')
    return promises.readFile(source)
  }
  inspect(file: string, symbol: 'main' | 'execute' = 'main'): Promise<string> { return this.command([path.join(this.runtimeRoot, 'runtime/import_node.py'), file, symbol]) }
  dataset(file: string, limit?: number): Promise<string> {
    return this.command([path.join(this.runtimeRoot, 'runtime/tabular_data.py'), file, ...(limit === undefined ? [] : [String(limit)])])
  }
  start(runFolder: string, onExit: (error?: Error) => void): ChildProcess {
    const log = fs.openSync(path.join(runFolder, 'execution.log'), 'a')
    const child = spawn(this.executable, [path.join(this.runtimeRoot, 'runtime', 'runner.py'), runFolder], {
      cwd: this.projectRoot, windowsHide: true, stdio: ['ignore', log, log],
      env: { ...process.env, MODEL_OS_API_URL: process.env.MODEL_OS_API_URL ?? `http://127.0.0.1:${process.env.MODEL_OS_PORT ?? 3001}`, PREFECT_API_URL: this.prefectUrl, PREFECT_SERVER_ALLOW_EPHEMERAL_MODE: 'false', PYTHONUTF8: '1' },
    })
    fs.closeSync(log)
    child.once('error', onExit)
    child.once('close', code => onExit(code === 0 ? undefined : new Error(`Workflow process exited with ${code}. See execution.log`)))
    return child
  }
}
