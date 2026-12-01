import * as React from "react";
import type { AppData, AppSummary } from "../../../../shared/apps";
import type { DeploymentStatus } from "../../../../shared/deployment";
import WorkflowInterface, { workflowError } from "../../models/WorkflowInterface";

export type GalleryPreview = { deployment: DeploymentStatus; data: AppData } | null;

export function useGalleryApps() {
  const [apps, setApps] = React.useState<AppSummary[]>();
  const [previews, setPreviews] = React.useState<Record<string, GalleryPreview>>({});
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    const api = new WorkflowInterface();
    let active = true;
    let request = 0;
    const load = async () => {
      const current = ++request;
      try {
        const saved = await api.listApps();
        if (!active || current !== request) return;
        setApps(saved);
        setError("");
        const deploymentIds = new Set(saved.filter(app => app.plots?.length).map(app => app.deploymentId));
        await Promise.all([...deploymentIds].map(async id => {
          let preview: GalleryPreview;
          try {
            const [deployment, data] = await Promise.all([api.currentDeployment(id), api.deploymentData(id)]);
            preview = { deployment, data };
          } catch {
            preview = null;
          }
          if (active && current === request) setPreviews(previous => ({ ...previous, [id]: preview }));
        }));
      } catch (failure) {
        if (active && current === request) setError(workflowError(failure));
      }
    };
    const refresh = () => { void load(); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, []);

  return { apps, previews, error };
}

const pinStorage = "modelos/gallery-pins";

export function useGalleryPins(apps?: AppSummary[]) {
  const [pins, setPins] = React.useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(pinStorage) ?? "[]");
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  });
  React.useEffect(() => { localStorage.setItem(pinStorage, JSON.stringify(pins)); }, [pins]);
  React.useEffect(() => {
    if (!apps) return;
    const ids = new Set(apps.map(app => app.id));
    setPins(current => current.every(id => ids.has(id)) ? current : current.filter(id => ids.has(id)));
  }, [apps]);
  const togglePin = (id: string) => setPins(current => current.includes(id)
    ? current.filter(pin => pin !== id) : [...current, id]);
  return { pins, togglePin };
}
