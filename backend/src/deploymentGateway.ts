import { createServer, request, type Server } from 'node:http'

export class DeploymentGateway {
  private server?: Server
  private target?: number
  private requests = new Map<number, number>()

  async open(port: number) {
    const server = createServer((incoming, outgoing) => {
      const target = this.target
      if (!target || incoming.url?.startsWith('/_modelos/')) {
        outgoing.writeHead(target ? 404 : 503).end()
        return
      }
      this.requests.set(target, (this.requests.get(target) ?? 0) + 1)
      outgoing.once('close', () => {
        const count = this.requests.get(target)!
        if (count === 1) this.requests.delete(target)
        else this.requests.set(target, count - 1)
      })
      const upstream = request({ host: '127.0.0.1', port: target, method: incoming.method,
        path: incoming.url, headers: incoming.headers }, response => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers)
        response.on('error', () => outgoing.destroy())
        response.pipe(outgoing)
      })
      upstream.on('error', () => {
        if (outgoing.headersSent) outgoing.destroy()
        else outgoing.writeHead(502).end(JSON.stringify({ error: 'Deployment listener is unavailable' }))
      })
      outgoing.once('close', () => upstream.destroy())
      incoming.pipe(upstream)
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', resolve)
    })
    this.server = server
  }

  route(port: number) { this.target = port }
  busy(port: number) { return this.requests.has(port) }
  close() { this.server?.close() }
}
