import type { JsonValue, Shape, Workflow } from './dsl.js'

export const defaultWorkPool = 'modelos-process'

export type DeploymentOptions = {
  name: string
  workPool: string
  inputNodeIds: string[]
  outputNodeIds: string[]
  port: number
  intervalSeconds: number
  outputPath: string
}

export type DeploymentDraft = DeploymentOptions & { workflow: Workflow }
export type DeploymentEvent = { timestamp: string; level: 'info' | 'success' | 'error'; message: string }
export type DeploymentStatus = {
  id: string
  name: string
  canvasId?: string
  canvasName?: string
  createdAt?: string
  deployedAt?: string
  previousVersion?: string
  history?: { name: string; deployedAt?: string }[]
  settings?: DeploymentOptions
  prefectFlowUrl?: string
  docsUrl?: string
  outputBindings?: { id: string; name: string; shape: Shape }[]
  workPool?: string
  mode: 'http' | 'scheduled'
  port?: number
  intervalSeconds?: number
  outputPath?: string
  inputs: Record<string, { name: string; ports: Record<string, Shape>; sourceId?: string;
    control?: 'dial' | 'variables'; labels?: Record<string, string>;
    defaults?: Record<string, JsonValue>; ranges?: Record<string, { min: number; max: number; step: number }> }>
  outputs: string[]
  prefectDeploymentUrl?: string
  prefectRunUrl?: string
  phase: 'registering' | 'waiting' | 'starting' | 'ready' | 'failed' | 'crashed' | 'stopped'
  error?: string
  events?: DeploymentEvent[]
}
