import * as fs from 'node:fs'
import * as path from 'node:path'

export const projectRoot = path.resolve(process.env.MODEL_OS_PROJECT_ROOT ?? process.cwd())
const localPython = path.join(process.cwd(), '.runtime/python.json')
export const pythonExecutable: string = process.env.MODEL_OS_PYTHON
  ?? (fs.existsSync(localPython) ? JSON.parse(fs.readFileSync(localPython, 'utf8').replace(/^\uFEFF/, '')).python
    : path.join(process.cwd(), '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'))
export const prefectUrl = process.env.PREFECT_API_URL ?? 'http://127.0.0.1:4201/api'
