import * as http from 'node:http'
import { z } from 'zod'
import { PackageDraftSchema, parseWorkflow, RunControl, ValuesSchema } from '../../shared/dsl.js'
import { WorkspaceAdapter } from './workspace.js'
import { PythonClient } from './python.js'
import { GenerationUseCase } from './generation.js'
import { RunUseCase } from './runs.js'
import { CanvasUseCase } from './canvases.js'
import { projectRoot, pythonExecutable, prefectUrl } from './config.js'
import { NodeImportUseCase } from './imports.js'
import { nodeView } from './nodeView.js'
import { SourceEditor } from './sourceEditor.js'
import { compileSchema, compileSchemaRequest, SchemaDesignUseCase } from './schemas.js'
import { DeploymentUseCase } from './deployments.js'
import { AppUseCase } from './apps.js'

const store = new WorkspaceAdapter(projectRoot)
const python = new PythonClient(pythonExecutable, projectRoot, prefectUrl)
const generation = new GenerationUseCase(store, python)
const editor = new SourceEditor(generation)
const runs = new RunUseCase(store, python, generation)
const canvases = new CanvasUseCase(store, generation.utilities)
const imports = new NodeImportUseCase(store, python)
const schemas = new SchemaDesignUseCase(store)
const deployments = new DeploymentUseCase(store, python, generation)
const apps = new AppUseCase(store, deployments)
await canvases.bootstrap(projectRoot)
await deployments.restoreWorker()

async function body(request: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > 8 * 1024 * 1024) throw new Error('Request exceeds 8 MB')
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}
const DraftSchema = z.object({ name: z.string().trim().min(1), namespace: z.string().default(''), category: z.enum(['connector', 'dataset', 'transformation']), prompt: z.string().trim().min(1) }).strict()

async function route(request: http.IncomingMessage): Promise<unknown> {
  const url = new URL(request.url!, 'http://127.0.0.1')
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const method = request.method
  const json = async () => JSON.parse((await body(request)).toString('utf8'))
  if (parts[0] === 'v1') {
    if (parts[1] === 'health') return { status: 'ok', workspace: store.root, prefect_api_url: python.prefectUrl }
    if (parts[1] === 'deployments') {
      if (method === 'GET' && parts.length === 2) return deployments.list(url.searchParams.get('canvasId') ?? undefined)
      if (method === 'GET' && parts[2] === 'work-pools' && parts.length === 3) return deployments.workPools()
      if (method === 'POST' && parts.length === 2) return deployments.start(await json())
      if (method === 'GET' && parts.length === 3) return deployments.read(parts[2])
      if (method === 'PUT' && parts.length === 3) return deployments.start(await json(), parts[2])
      if (method === 'DELETE' && parts.length === 3) {
        const result = await deployments.remove(parts[2])
        await apps.removeForDeployment(parts[2])
        return result
      }
      if (method === 'GET' && parts[3] === 'data') return deployments.data(parts[2])
      if (method === 'GET' && parts[3] === 'current') return deployments.current(parts[2])
      if (method === 'POST' && parts[3] === 'run') return deployments.run(parts[2], await json())
      if (method === 'POST' && parts[3] === 'rollback' && parts.length === 4) return deployments.rollback(parts[2])
    }
    if (parts[1] === 'apps' && parts.length <= 3) {
      if (method === 'GET') return parts[2] ? apps.read(parts[2]) : apps.list()
      if (method === 'POST' && !parts[2]) return apps.create(await json())
      if (method === 'PUT' && parts[2]) return apps.save(parts[2], await json())
      if (method === 'DELETE' && parts[2]) return apps.delete(parts[2])
    }
    if (parts[1] === 'schemas' && parts.length <= 3) {
      if (method === 'GET') return parts[2] ? schemas.read(parts[2]) : schemas.list()
      if (method === 'POST' && parts[2] === 'compile') {
        const { document, dialect } = compileSchemaRequest.parse(await json())
        return compileSchema(document, dialect)
      }
      if (method === 'POST' && !parts[2]) return schemas.create(await json())
      if (method === 'PUT' && parts[2]) return schemas.update(parts[2], await json())
      if (method === 'DELETE' && parts[2]) return schemas.delete(parts[2])
    }
    if (parts[1] === 'utilities') {
      const utilities = generation.utilities
      const file = z.string().trim().min(1)
      const revision = z.string().regex(/^[a-f0-9]{64}$/)
      const names = z.record(z.string())
      if (method === 'GET' && !parts[2]) return utilities.status()
      if (method === 'POST' && parts[2] === 'preview-file') return utilities.previewFile(z.object({ file }).strict().parse(await json()).file)
      if (method === 'PATCH' && parts[2] === 'file') {
        const value = z.object({ file, revision }).strict().parse(await json())
        return utilities.setFile(value.file, value.revision)
      }
      if (method === 'POST' && !parts[2]) {
        const value = z.object({ code: z.string().trim().min(1), revision }).strict().parse(await json())
        return utilities.append(value.code, value.revision)
      }
      if (method === 'POST' && parts[2] === 'preview-migration') return utilities.previewMigration(z.object({ names }).strict().parse(await json()).names)
      if (method === 'POST' && parts[2] === 'migrate') {
        const value = z.object({ names, revision }).strict().parse(await json())
        return utilities.applyMigration(value.names, value.revision)
      }
    }
    if (parts[1] === 'packages') {
      if (method === 'POST' && !parts[2]) return generation.packages.publish(PackageDraftSchema.parse(await json()))
      if (method === 'GET' && parts[2]) return generation.packages.read(parts[2])
      if (method === 'PATCH' && parts[2]) return generation.packages.update(parts[2], PackageDraftSchema.parse(await json()))
    }
    if (parts[1] === 'nodes') {
      if (parts[2] && parts[3] === 'documentation' && method === 'GET') return editor.documentation(parts[2])
      if (parts[2] && parts[3] === 'editor') {
        if (method === 'GET') {
          const limit = z.coerce.number().int().min(1).max(1000).parse(url.searchParams.get('limit') ?? 100)
          const offset = z.coerce.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).parse(url.searchParams.get('offset') ?? 0)
          return editor.read(parts[2], limit, offset)
        }
        if (method === 'PATCH') {
          const edit = z.discriminatedUnion('kind', [
            z.object({ kind: z.literal('code'), content: z.string().min(1) }).strict(),
            z.object({ kind: z.literal('table'), columns: z.array(z.string().refine(name => !!name.trim(), 'Column name cannot be blank')), cells: z.array(z.object({
              row: z.number().int().nonnegative(), column: z.number().int().nonnegative(),
              value: z.union([z.string(), z.number().finite(), z.boolean(), z.null()]),
            }).strict()) }).strict(),
          ])
          const value = z.object({ revision: z.string().regex(/^[a-f0-9]{64}$/), edit }).strict().parse(await json())
          await editor.save(parts[2], value.revision, value.edit)
          return { saved: true }
        }
      }
      if (method === 'POST' && parts[2] === 'dataset-upload') {
        const value = z.object({ draft: DraftSchema.extend({ prompt: z.string() }), file: z.object({ name: z.string(), content: z.string(), encoding: z.literal('base64').optional(), path: z.string().optional() }) }).parse(await json())
        return generation.stageDataset(value.draft, value.file)
      }
      if (method === 'POST' && parts[2] === 'sync') {
        const value = z.object({ definition_ids: z.array(z.string().min(1)).max(1000) }).strict().parse(await json())
        return generation.syncNodes(value.definition_ids)
      }
      if (method === 'POST' && parts[3] === 'approve-dataset') return generation.approveDataset(parts[2])
      if (method === 'POST' && parts[3] === 'inspect') return generation.inspectNode(parts[2])
      if (method === 'GET' && parts[2] === 'status') return generation.sourceStatus()
      if (method === 'POST' && parts[2] === 'import') {
        const value = z.object({ draft: DraftSchema.extend({ prompt: z.string() }), file: z.object({ name: z.string(), content: z.string(), path: z.string().optional() }) }).parse(await json())
        return generation.importNode(value.draft, value.file)
      }
      if (method === 'GET') return generation.definitions()
      if (method === 'POST') return generation.requestNode(DraftSchema.parse(await json()))
    }
    if (parts[1] === 'requests') {
      if (method === 'GET') return parts[2] ? store.read(`requests/${parts[2]}/request.json`) : store.list('requests', true)
      if (method === 'POST' && parts[3] === 'claim') return generation.claim(parts[2])
      if (method === 'POST' && parts[3] === 'submit') return generation.submit(parts[2], await json())
      if (method === 'POST' && parts[3] === 'approve') return generation.approve(parts[2])
      if (method === 'POST' && parts[3] === 'fail') { await generation.fail(parts[2], (await json()).error); return { status: 'failed' } }
    }
    if (parts[1] === 'workflows') {
      if (method === 'GET') return parts[2] ? store.read(`workflows/${parts[2]}.json`) : store.list('workflows')
      if (method === 'POST' && parts[2] === 'generate') return generation.requestWorkflow(await json())
      if (method === 'POST' && parts[2] === 'run') return runs.start(await json())
      if (method === 'POST' && !parts[2]) {
        const workflow = parseWorkflow(await json())
        await store.write(`workflows/${workflow.id}.json`, workflow)
        return workflow
      }
    }
    if (parts[1] === 'runs') {
      if (method === 'GET' && parts[2]) return runs.read(parts[2])
      if (method === 'POST' && parts[3] === 'cancel') return runs.cancel(parts[2])
      if (method === 'POST' && parts[3] === 'resume') {
        const control: RunControl = z.object({ breakpoints: z.record(z.boolean()) }).strict().parse(await json())
        return runs.resume(parts[2], control)
      }
    }
  }
  if (parts[0] === 'files') {
    if (method === 'GET') return parts[2] ? { content: await canvases.read(parts[1], parts[2]) } : canvases.list(parts[1])
    if (method === 'DELETE') { await canvases.remove(parts[1], parts[2]); return { message: 'Deleted' } }
    if (method === 'POST' || method === 'PATCH') {
      const value = z.object({ resourceName: z.string(), resourcePath: z.string(), resourceContent: z.string() }).parse(await json())
      await canvases.write(value.resourcePath, value.resourceName, ValuesSchema.parse(JSON.parse(value.resourceContent)))
      return { message: 'Saved' }
    }
  }
  if (parts[0] === 'node-content' && method === 'POST') {
    const value = await json()
    return generation.source(value.src)
  }
  if (parts[0] === 'node' && method === 'POST') {
    const form = await new Response(await body(request), { headers: { 'Content-Type': request.headers['content-type']! } }).formData()
    const file = form.get('file_upload')
    if (!file || typeof file === 'string') throw new Error('Select a Python node file')
    return imports.execute({ name: file.name, content: await file.text() })
  }
  throw Object.assign(new Error('Endpoint not found'), { status: 404 })
}

const server = http.createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', process.env.MODEL_OS_FRONTEND_ORIGIN ?? 'http://127.0.0.1:5173')
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  response.setHeader('Content-Type', 'application/json')
  if (request.method === 'OPTIONS') { response.writeHead(204).end(); return }
  try {
    const url = new URL(request.url!, 'http://127.0.0.1')
    const taskRun = url.pathname.match(/^\/v1\/runs\/([a-f\d-]+)\/tasks\/([^/]+)\/view$/i)
    if (request.method === 'GET' && taskRun) {
      const runId = z.string().uuid().parse(taskRun[1])
      const location = await runs.taskRunUrl(runId, decodeURIComponent(taskRun[2]), url.searchParams.get('scope') ?? undefined)
      response.writeHead(302, { Location: location, 'Cache-Control': 'no-store' }).end()
      return
    }
    const packageFlow = new URL(request.url!, 'http://127.0.0.1').pathname.match(/^\/v1\/prefect\/flow-runs\/([a-f\d-]+)\/flow$/i)
    if (request.method === 'GET' && packageFlow) {
      const runId = z.string().uuid().parse(packageFlow[1])
      const run = await fetch(`${prefectUrl}/flow_runs/${runId}`)
      if (!run.ok) throw Object.assign(new Error('Prefect could not find this package run'), { status: run.status })
      const flowId = z.object({ flow_id: z.string().uuid() }).parse(await run.json()).flow_id
      const ui = new URL(prefectUrl)
      ui.pathname = ui.pathname.replace(/\/api\/?$/, '') + `/flows/flow/${flowId}`
      response.writeHead(302, { Location: ui.href, 'Cache-Control': 'no-store' }).end()
      return
    }
    const payload = new URL(request.url!, 'http://127.0.0.1').pathname.match(/^\/v1\/runs\/([^/]+)\/payloads\/([^/]+)\/(inputs|outputs)$/)
    if (request.method === 'GET' && payload) {
      const value = await runs.payload(decodeURIComponent(payload[1]), decodeURIComponent(payload[2]), payload[3] as 'inputs' | 'outputs')
      response.setHeader('Content-Disposition', `attachment; filename="${payload[3]}.json"`)
      response.end(JSON.stringify(value, null, 2))
      return
    }
    const view = new URL(request.url!, 'http://127.0.0.1').pathname.match(/^\/v1\/nodes\/([^/]+)\/view$/)
    if (request.method === 'GET' && view) {
      const definition = await canvases.read('node_registry', `${decodeURIComponent(view[1])}.json`) as { name: string, src: string }
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
      const count = new URL(request.url!, 'http://127.0.0.1').searchParams.get('limit')
      const limit = count === null ? 100 : Number(count)
      if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Preview count must be a positive whole number')
      const source = await generation.datasets.preview(decodeURIComponent(view[1]), limit) ?? await generation.source(definition.src)
      response.end(nodeView(definition.name, source.filename, source.content, limit))
    } else response.end(JSON.stringify(await route(request)))
  } catch (error) {
    console.error('Request failed', request.method, request.url, error)
    response.writeHead((error as { status?: number }).status ?? 400)
    response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error), code: (error as { code?: string }).code }))
  }
})
server.listen(Number(process.env.MODEL_OS_PORT ?? 3001), '127.0.0.1', () => console.log('modelOS TypeScript API listening', server.address()))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => {
  deployments.shutdown()
  void runs.shutdown().finally(() => server.close(() => process.exit(0)))
})
