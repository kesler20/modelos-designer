import DatabaseInterface from './DatabaseInterface'
import type { DeploymentDraft, DeploymentStatus } from '../../../shared/deployment'
import type { AppData, AppSummary, SavedApp } from '../../../shared/apps'
import type { GenerationRequest, NodeDefinition, NodeDraft, PackageDraft, PackagePublication, PackageSource, RunControl, RunState, Workflow, WorkflowBoundary } from '../../../shared/dsl'
import type { NodeConfig } from '../entities'

export type UtilitySettings = { file: string, revision: string, errors: Record<string, string> }
export type SourceStatus = Record<string, { changed: boolean, revision?: string, baseline?: string }>
export const sourceReviewPrefix = "modelos/source-review/";
export const sourceReviewKey = (id: string) => sourceReviewPrefix + id;
export type TableCell = string | number | boolean | null
export type SourceDocument = { name: string, filename: string, revision: string } & (
  { kind: 'code', content: string, symbol?: string } |
  { kind: 'table', columns: string[], rows: unknown[][], total: number, editable: boolean, readOnlyReason?: string }
)
export type SourceEdit = { kind: 'code', content: string } |
  { kind: 'table', columns: string[], cells: { row: number, column: number, value: TableCell }[] }
export type UtilityFilePreview = { revision: string, unavailable: string[], errors: Record<string, string> }
export type UtilityMigrationPreview = { revision: string, issue?: string, candidates: { id: string, name: string, suggestedName: string }[] }

export function prefectFlowRunUrl(id: string): string {
  return `/v1/prefect/flow-runs/${encodeURIComponent(id)}`
}

export function workflowError(error: unknown): string {
  const response = error as { response?: { data?: { error?: string } }, message?: string }
  return response?.response?.data?.error ?? response?.message ?? String(error)
}
export function workflowErrorCode(error: unknown): string | undefined {
  const failure = error as { code?: string, response?: { data?: { code?: string } } };
  return failure.response?.data?.code ?? failure.code;
}

export default class WorkflowInterface implements WorkflowBoundary {
  private db = new DatabaseInterface()
  private async post<T>(endpoint: string, body: unknown): Promise<T> {
    const { result, error } = await this.db.CREATE<unknown, T>(endpoint, body)
    if (error || result === undefined) throw Object.assign(new Error(workflowError(error)), { code: workflowErrorCode(error) })
    return result
  }
  private async get<T>(endpoint: string): Promise<T> {
    const { result, error } = await this.db.READ<T>(endpoint)
    if (error || result === undefined) throw new Error(workflowError(error))
    return result
  }
  publishPackage(draft: PackageDraft): Promise<PackagePublication> { return this.post('v1/packages', draft) }
  deploy(draft: DeploymentDraft): Promise<DeploymentStatus> { return this.post('v1/deployments', draft) }
  async replaceDeployment(id: string, draft: DeploymentDraft): Promise<DeploymentStatus> {
    return this.put(`v1/deployments/${encodeURIComponent(id)}`, draft)
  }
  listDeployments(canvasId?: string): Promise<DeploymentStatus[]> {
    return this.get('v1/deployments' + (canvasId ? '?canvasId=' + encodeURIComponent(canvasId) : ''))
  }
  deploymentData(id: string): Promise<AppData> { return this.get(`v1/deployments/${encodeURIComponent(id)}/data`) }
  async removeDeployment(id: string): Promise<void> {
    const { error } = await this.db.DELETE(`v1/deployments/${encodeURIComponent(id)}`)
    if (error) throw new Error(workflowError(error))
  }
  currentDeployment(id: string): Promise<DeploymentStatus> { return this.get(`v1/deployments/${encodeURIComponent(id)}/current`) }
  runDeployment(id: string, inputs: unknown): Promise<AppData> { return this.post(`v1/deployments/${encodeURIComponent(id)}/run`, inputs) }
  rollbackDeployment(id: string): Promise<DeploymentStatus> { return this.post(`v1/deployments/${encodeURIComponent(id)}/rollback`, {}) }
  listApps(): Promise<AppSummary[]> { return this.get('v1/apps') }
  readApp(id: string): Promise<SavedApp> { return this.get(`v1/apps/${encodeURIComponent(id)}`) }
  createApp(name: string, deploymentId: string): Promise<SavedApp> { return this.post('v1/apps', { name, deploymentId }) }
  saveApp(app: SavedApp): Promise<SavedApp> { return this.put(`v1/apps/${encodeURIComponent(app.id)}`, app) }
  async deleteApp(id: string): Promise<void> {
    const { error } = await this.db.DELETE(`v1/apps/${encodeURIComponent(id)}`)
    if (error) throw new Error(workflowError(error))
  }
  private async put<T>(endpoint: string, value: unknown): Promise<T> {
    const { result, error } = await this.db.UPDATE<unknown, T>(endpoint, value, 'put')
    if (error || result === undefined) throw new Error(workflowError(error))
    return result
  }
  readDeployment(id: string): Promise<DeploymentStatus> { return this.get(`v1/deployments/${encodeURIComponent(id)}`) }
  deploymentWorkPools(): Promise<string[]> { return this.get('v1/deployments/work-pools') }
  utilitySettings(): Promise<UtilitySettings> { return this.get('v1/utilities') }
  previewUtilityFile(file: string): Promise<UtilityFilePreview> { return this.post('v1/utilities/preview-file', { file }) }
  async setUtilityFile(file: string, revision: string): Promise<UtilitySettings> {
    const { result, error } = await this.db.UPDATE<{ file: string, revision: string }, UtilitySettings>('v1/utilities/file', { file, revision })
    if (error || !result) throw new Error(workflowError(error))
    return result
  }
  appendUtility(code: string, revision: string): Promise<NodeConfig> { return this.post('v1/utilities', { code, revision }) }
  previewUtilityMigration(names: Record<string, string>): Promise<UtilityMigrationPreview> {
    return this.post('v1/utilities/preview-migration', { names })
  }
  migrateUtilities(names: Record<string, string>, revision: string): Promise<UtilityMigrationPreview> {
    return this.post('v1/utilities/migrate', { names, revision })
  }
  readPackage(id: string): Promise<PackageSource> { return this.get(`v1/packages/${encodeURIComponent(id)}`) }
  async updatePackage(id: string, draft: PackageDraft): Promise<PackageSource> {
    const { result, error } = await this.db.UPDATE<PackageDraft, PackageSource>(`v1/packages/${encodeURIComponent(id)}`, draft)
    if (error || !result) throw new Error(workflowError(error))
    return result
  }
  requestNodeGeneration(draft: NodeDraft): Promise<GenerationRequest> { return this.post('v1/nodes', draft) }
  inspectNode(id: string): Promise<import('../entities').NodeConfig> { return this.post(`v1/nodes/${encodeURIComponent(id)}/inspect`, {}) }
  syncNodes(definitionIds: string[]): Promise<{ nodes: import('../entities').NodeConfig[], errors: { id: string, error: string }[] }> { return this.post('v1/nodes/sync', { definition_ids: definitionIds }) }
  stageDataset(draft: NodeDraft, file: { name: string, content: string, encoding?: 'base64' }): Promise<{ id: string, node: import('../entities').NodeConfig }> { return this.post('v1/nodes/dataset-upload', { draft, file }) }
  approveDataset(id: string): Promise<import('../entities').NodeConfig> { return this.post(`v1/nodes/${encodeURIComponent(id)}/approve-dataset`, {}) }
  importNode(draft: NodeDraft, file: { name: string, content: string }): Promise<GenerationRequest> { return this.post('v1/nodes/import', { draft, file }) }
  readSourceStatus(): Promise<SourceStatus> { return this.get('v1/nodes/status') }
  nodeViewUrl(id: string, limit: number): string { return `${this.db.url}/v1/nodes/${encodeURIComponent(id)}/view?limit=${limit}` }
  taskRunUrl(runId: string, nodeId: string, scope?: string): string {
    const query = scope ? `?scope=${encodeURIComponent(scope)}` : ''
    return `${this.db.url}/v1/runs/${encodeURIComponent(runId)}/tasks/${encodeURIComponent(nodeId)}/view${query}`
  }
  nodeDocumentation(id: string): Promise<{ description: string }> { return this.get(`v1/nodes/${encodeURIComponent(id)}/documentation`) }
  nodeEditor(id: string, limit: number, offset: number): Promise<SourceDocument> { return this.get(`v1/nodes/${encodeURIComponent(id)}/editor?limit=${limit}&offset=${offset}`) }
  async saveNodeSource(id: string, revision: string, edit: SourceEdit): Promise<void> {
    const { error, result } = await this.db.UPDATE<{ revision: string, edit: SourceEdit }, { saved: boolean }>(`v1/nodes/${encodeURIComponent(id)}/editor`, { revision, edit })
    if (error || !result?.saved) throw new Error(workflowError(error))
  }
  packageFlowUrl(runId: string): string { return `${this.db.url}/v1/prefect/flow-runs/${encodeURIComponent(runId)}/flow` }
  approveNode(requestId: string): Promise<NodeDefinition> { return this.post(`v1/requests/${requestId}/approve`, {}) }
  requestWorkflowGeneration(workflow: Workflow): Promise<GenerationRequest> { return this.post('v1/workflows/generate', workflow) }
  startRun(workflow: Workflow): Promise<RunState> { return this.post('v1/workflows/run', workflow) }
  readRun(runId: string): Promise<RunState> { return this.get(`v1/runs/${runId}`) }
  resumeRun(runId: string, control: RunControl): Promise<RunState> { return this.post(`v1/runs/${runId}/resume`, control) }
  cancelRun(runId: string): Promise<RunState> { return this.post(`v1/runs/${runId}/cancel`, {}) }
  listNodeReviews(): Promise<GenerationRequest[]> { return this.get('v1/requests?status=review') }
  rejectNode(requestId: string) { return this.post(`v1/requests/${encodeURIComponent(requestId)}/fail`, { error: 'Proposal rejected' }) }
  readRequest(requestId: string): Promise<GenerationRequest> { return this.get(`v1/requests/${requestId}`) }
}
