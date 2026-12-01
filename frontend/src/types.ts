import { z } from "zod";
import { ReactFlowCanvasSchema } from "./schema";
import { NodeConfigSchema } from "./entities";

export enum CardDetail {
  Node = "Node",
  Variable = "Variable",
  Variables = "Variables",
  Output = "Output",
  Package = "Package",
}

export type NodeConfigInput = z.input<typeof NodeConfigSchema>;
export type ReactFlowCanvasInput = z.input<typeof ReactFlowCanvasSchema>;
export type ResolutionType = "second" | "minute" | "hour" | "day" | "week";
