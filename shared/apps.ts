import { z } from 'zod'
import { JsonSchema, ShapeSchema } from './dsl.js'

export const traceTypes = ['bar', 'area', 'line', 'scatter'] as const
export const plotTypes = [...traceTypes, 'indicator'] as const
export const cardSurfaces = ['white', 'glass', 'canvas'] as const
export const PlotSchema = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(100),
  type: z.enum(plotTypes),
  traces: z.array(z.object({ outputId: z.string(), path: z.array(z.string()), color: z.string().regex(/^#[0-9a-f]{6}$/i), type: z.enum(traceTypes).optional(), shape: ShapeSchema.optional() })),
  xLabel: z.string().max(100).default(''), yLabel: z.string().max(100).default(''),
  xScale: z.enum(['linear', 'log']).default('linear'), yScale: z.enum(['linear', 'log']).default('linear'),
}).strict()
export const AppSchema = z.object({
  id: z.string().uuid(), deploymentId: z.string().uuid(), name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(240).optional(),
  cardSurface: z.enum(cardSurfaces).optional(),
  fitToContent: z.boolean().optional(),
  plots: z.array(PlotSchema),
  controls: z.array(z.object({
    sourceId: z.string(), port: z.string(), label: z.string().trim().min(1).max(100), shape: ShapeSchema,
    hidden: z.boolean(), value: JsonSchema.optional(),
    range: z.object({ min: z.number(), max: z.number(), step: z.number().positive() }).refine(value => value.min < value.max).optional(),
  }).strict()),
  layout: z.record(z.array(z.object({
    i: z.string(), x: z.number().int().nonnegative(), y: z.number().int().nonnegative(),
    w: z.number().int().positive(), h: z.number().int().positive(),
  }).strict())),
}).strict()
export type SavedApp = z.infer<typeof AppSchema>
export type AppSummary = Pick<SavedApp, 'id' | 'name' | 'deploymentId' | 'description' | 'plots' | 'cardSurface'>
export type AppPlot = z.infer<typeof PlotSchema>
export type AppControl = SavedApp['controls'][number]
export type AppData = { latest?: { timestamp: string; outputs: Record<string, unknown>; prefectRunId?: string }, history?: Record<string, Record<string, unknown>[]> }
export const controlKey = (sourceId: string, port: string) => JSON.stringify([sourceId, port])
