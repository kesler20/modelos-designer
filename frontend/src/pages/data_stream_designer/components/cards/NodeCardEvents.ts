import * as React from "react";
import type { NodeConfig } from "@modelOS/entities";

export const NodeCardEvents = React.createContext<{
  sourceStatus: Record<string, { changed: boolean }>;
  tableColumnThreshold: number;
  connectedOutputs: Record<string, string[]>;
  onEventOpen: (id: string, data: NodeConfig) => void;
  onEventOpenRun: (id: string, data: NodeConfig) => void;
  onEventDocumentation: (data: NodeConfig) => void;
  onEventToggle: (id: string) => void;
} | undefined>(undefined);
