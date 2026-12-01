import { randomUUID } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { z } from 'zod'
import { AppSchema, type SavedApp } from '../../shared/apps.js'
import type { DeploymentUseCase } from './deployments.js'
import type { WorkspaceAdapter } from './workspace.js'

const Name = z.string().trim().min(1).max(100)

export class AppUseCase {
  constructor(readonly store: WorkspaceAdapter, readonly deployments: DeploymentUseCase) {}

  private path(id: string) { return 'apps/' + z.string().uuid().parse(id) + '.json' }

  private async records() {
    if (!await this.store.exists('apps')) return []
    const files = await readdir(this.store.resolve('apps'))
    const apps = await Promise.all(files.filter(file => file.endsWith('.json')).map(async file => {
      try { return await this.store.read<SavedApp>('apps/' + file) }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        return undefined
      }
    }))
    return apps.filter(app => app !== undefined)
  }

  private async discardIfDeploymentRemoved(app: SavedApp) {
    if (!z.string().uuid().safeParse(app.deploymentId).success ||
      !await this.store.exists(`deployments/${app.deploymentId}/removed.json`)) return false
    await rm(this.store.resolve(this.path(app.id)), { force: true })
    return true
  }

  async removeForDeployment(id: string) {
    const apps = await this.records()
    await Promise.all(apps.filter(app => app.deploymentId === id).map(app => this.discardIfDeploymentRemoved(app)))
  }

  async list() {
    const apps = (await Promise.all((await this.records()).map(async app =>
      await this.discardIfDeploymentRemoved(app) ? undefined : app))).filter(app => app !== undefined)
    return apps.map(({ id, name, deploymentId, description, plots, cardSurface }) => ({
      id, name, deploymentId, description, plots, cardSurface,
    }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async read(id: string) {
    const path = this.path(id)
    if (!await this.store.exists(path)) throw Object.assign(new Error('App not found'), { status: 404 })
    const app = AppSchema.parse(await this.store.read(path))
    if (await this.discardIfDeploymentRemoved(app)) throw Object.assign(new Error('App not found'), { status: 404 })
    return app
  }

  async create(value: unknown) {
    const { name, deploymentId } = z.object({ name: Name, deploymentId: z.string().uuid() }).strict().parse(value)
    const deployment = await this.deployments.metadata(deploymentId)
    if (!deployment.prefectDeploymentUrl) throw new Error('Deploy the workflow before building an app')
    const app: SavedApp = {
      id: randomUUID(), name, deploymentId, layout: {},
      plots: [{ id: randomUUID(), name: 'Results', type: deployment.mode === 'http' ? 'bar' : 'area', traces: [],
        xLabel: '', yLabel: '', xScale: 'linear', yScale: 'linear' }],
      controls: Object.values(deployment.inputs).flatMap(input => Object.entries(input.ports).map(([port, shape]) => ({
        sourceId: input.sourceId ?? input.name, port, label: input.labels?.[port] || port, shape, hidden: false,
        value: input.defaults?.[port], range: input.ranges?.[port],
      }))),
    }
    await this.store.write(this.path(app.id), app)
    if (await this.discardIfDeploymentRemoved(app)) throw Object.assign(new Error('Deployment was removed'), { status: 404 })
    return app
  }

  async save(id: string, value: unknown) {
    const previous = await this.read(id)
    const app = AppSchema.parse(value)
    if (app.id !== id || app.deploymentId !== previous.deploymentId) throw new Error('App identity and deployment must match')
    await this.store.write(this.path(id), app)
    if (await this.discardIfDeploymentRemoved(app)) throw Object.assign(new Error('Deployment was removed'), { status: 404 })
    return app
  }

  async delete(id: string) {
    await this.read(id)
    await rm(this.store.resolve(this.path(id)), { force: true })
    return { deleted: true }
  }
}
