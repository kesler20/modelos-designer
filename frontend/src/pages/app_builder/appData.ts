import * as React from "react";
import type { AppData, AppPlot, SavedApp } from "../../../../shared/apps";
import type { DeploymentStatus } from "../../../../shared/deployment";
import type { Shape } from "../../../../shared/dsl";
import WorkflowInterface, { workflowError } from "../../models/WorkflowInterface";

export function useAppData(id: string | undefined) {
  const api = React.useMemo(() => new WorkflowInterface(), []);
  const [app, setApp] = React.useState<SavedApp>();
  const [deployment, setDeployment] = React.useState<DeploymentStatus>();
  const [data, setData] = React.useState<AppData>({});
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (!id) return;
    let active = true;
    let timer: number | undefined;
    setApp(undefined);
    setDeployment(undefined);
    setData({});
    setError("");
    const load = async () => {
      try {
        const saved = await api.readApp(id);
        if (!active) return;
        setApp(saved);
        const refresh = async () => {
          try {
            const [status, results] = await Promise.all([api.currentDeployment(saved.deploymentId), api.deploymentData(saved.deploymentId)]);
            if (active) {
              setDeployment(status);
              setData(previous => previous.latest && results.latest &&
                Date.parse(previous.latest.timestamp) > Date.parse(results.latest.timestamp) ? previous : results);
              setError("");
            }
          } catch (failure) { if (active) setError(workflowError(failure)); }
          if (active) timer = window.setTimeout(refresh, 3000);
        };
        await refresh();
      } catch (failure) { if (active) setError(workflowError(failure)); }
    };
    void load();
    return () => { active = false; window.clearTimeout(timer); };
  }, [api, id]);
  return { api, app, setApp, deployment, data, setData, error, setError };
}

export const traceKey = (outputId: string, path: string[]) => JSON.stringify([outputId, path]);
const traceColors = ["#0284c7", "#059669", "#7c3aed", "#ea580c", "#db2777"];
const numeric = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const field = (value: unknown, key: string): unknown =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>)[key] : undefined;
const pathValue = (value: unknown, path: string[]) => path.reduce(field, value);

export function availableTraces(deployment: DeploymentStatus, data: AppData) {
  const outputs = deployment.outputBindings ?? deployment.outputs.map(name => ({ id: name, name, shape: "json" as Shape }));
  return outputs.flatMap(output => {
    const sample = data.latest?.outputs[output.name] ?? Object.values(data.history?.[output.name]?.at(-1) ?? {})[0];
    const leaves = (shape: Shape, value: unknown, path: string[]): { path: string[]; shape: Shape }[] => {
      if (typeof shape === "object" && !Array.isArray(shape))
        return Object.entries(shape).flatMap(([name, child]) => leaves(child, field(value, name), [...path, name]));
      if (shape === "json" && value && typeof value === "object" && !Array.isArray(value))
        return Object.entries(value).flatMap(([name, child]) => leaves("json", child, [...path, name]));
      return [{ path, shape }];
    };
    return leaves(output.shape, sample, []).map(trace => ({
      ...trace, outputId: output.id, outputName: output.name, key: traceKey(output.id, trace.path),
      label: [output.name, ...trace.path].join("."),
    }));
  });
}

export function plotSeries(plot: AppPlot, deployment: DeploymentStatus, data: AppData) {
  const choices = availableTraces(deployment, data);
  const selected = plot.traces.length ? plot.traces : choices.map((trace, index) => ({
    ...trace, color: traceColors[index % traceColors.length], type: undefined,
  }));
  return selected.flatMap(trace => {
    const choice = choices.find(item => item.key === traceKey(trace.outputId, trace.path));
    if (!choice || (trace.shape && JSON.stringify(trace.shape) !== JSON.stringify(choice.shape))) return [];
    const { label, outputName } = choice;
    const type = trace.type ?? plot.type;
    if (deployment.mode === "scheduled") {
      const points = (data.history?.[outputName] ?? []).slice(-60).flatMap(entry =>
        Object.entries(entry).flatMap(([timestamp, value]) => {
          const result = pathValue(value, trace.path);
          return numeric(result) ? [{ x: timestamp, y: result }] : [];
        }));
      return points.length ? [{ label, type, color: trace.color, points }] : [];
    }
    const value = pathValue(data.latest?.outputs[outputName], trace.path);
    const points = Array.isArray(value) ? value.flatMap((item, index) => numeric(item) ? [{ x: index, y: item }] : [])
      : numeric(value) ? [{ x: label, y: value }] : [];
    return points.length ? [{ label, type, color: trace.color, points }] : [];
  });
}
