// Pure contracts shared with the editor. No filesystem or process access.
export { canvasToWorkflow, workflowToCanvas, catalogueDefinition } from '../shared/canvas'
export { parseWorkflow, parseDefinition, buildStructure } from '../shared/dsl'
export { namedNodeSource, workflowSource, preserveOutputOrder } from '../shared/naming'
export { effectiveInterface } from '../backend/src/compiler'
export { nameExecution } from '../backend/src/executionNames'
export { renderRelationalSql } from '../shared/renderRelationalSql'
export { validateRelational } from '../shared/validateRelational'

import { AppSchema } from '../shared/apps'
export const parseApp = (value:unknown) => AppSchema.parse(value)
