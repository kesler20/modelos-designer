import * as React from "react";

type VariablesEvents = {
  previewCount: number;
  editors: Record<string, { active?: string; drafts?: Record<string, string>; errors?: Record<string, string> }>;
  onEventSelect: (id: string, port: string) => void;
  onEventFill: (id: string, port: string, value: number) => void;
  onEventLengthChange: (id: string, port: string, length: number) => void;
  onEventBoundsChange: (id: string, port: string, bound: "min" | "max", value: number) => void;
};
export const VariablesCardEvents = React.createContext<VariablesEvents | undefined>(undefined);
