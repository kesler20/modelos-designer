import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  LuBookOpen, LuCircleCheck, LuCirclePlay, LuCircleX, LuClock3, LuFileText, LuGitFork,
  LuHistory, LuLayers, LuMinus, LuNetwork, LuPackage, LuPencil, LuPlus, LuRotateCcw,
  LuSearch, LuServer, LuTrash2, LuWorkflow, LuZap,
} from "react-icons/lu";
import type { DeploymentStatus } from "../../../../shared/deployment";
import type { SavedApp } from "../../../../shared/apps";
import Sidebar from "../../components/sidebar/Sidebar";
import Header from "../../components/header/Header";
import LoadingSpinner from "../../components/animated_components/LoadingSpinner";
import EmptyList from "../../components/empty/EmptyList";
import WorkflowInterface, { workflowError } from "../../models/WorkflowInterface";

const action = "rounded-full border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-sky-50 disabled:opacity-50";
const iconAction = "inline-grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-sky-100 bg-white/85 text-sky-800 hover:border-sky-300 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-35";
type ListedApp = Pick<SavedApp, "id" | "name" | "deploymentId">;
const deploying = (phase: DeploymentStatus["phase"]) => phase === "registering" || phase === "waiting" || phase === "starting";
const statusLabel = {
  registering: "Registering", waiting: "Waiting for worker", starting: "Checking health",
  ready: "Active", failed: "Failed", crashed: "Crashed", stopped: "Stopped",
};
const formatDate = (value?: string) => value
  ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Date unavailable";
const filters = [
  { id: "all", label: "Deployments", icon: LuLayers, colour: "text-sky-800" },
  { id: "ready", label: "Active", icon: LuCircleCheck, colour: "text-emerald-700" },
  { id: "deploying", label: "Deploying", icon: LuZap, colour: "text-blue-700" },
  { id: "failed", label: "Failed", icon: LuCircleX, colour: "text-rose-700" },
  { id: "stopped", label: "Stopped", icon: LuMinus, colour: "text-slate-600" },
] as const;
const group = (phase: DeploymentStatus["phase"]) => deploying(phase) ? "deploying" : phase === "crashed" ? "failed" : phase;

export default function AppListPage() {
  const api = React.useMemo(() => new WorkflowInterface(), []);
  const navigate = useNavigate();
  const [apps, setApps] = React.useState<ListedApp[]>([]);
  const [deployments, setDeployments] = React.useState<DeploymentStatus[]>([]);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [editing, setEditing] = React.useState<{ id: string; name: string }>();
  const [choosing, setChoosing] = React.useState<string>();
  const [loaded, setLoaded] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<typeof filters[number]["id"]>("all");

  React.useEffect(() => {
    let active = true;
    setError("");
    setEditing(undefined);
    let timer: number | undefined;
    void api.listApps().then(saved => { if (active) setApps(saved); })
      .catch(failure => { if (active) setError(workflowError(failure)); });
    const refresh = async () => {
      try {
        const available = await api.listDeployments();
        if (active) { setDeployments(available); setLoaded(true); }
      } catch (failure) { if (active) setError(workflowError(failure)); }
      finally { if (active) timer = window.setTimeout(refresh, 2500); }
    };
    void refresh();
    return () => { active = false; window.clearTimeout(timer); };
  }, [api]);

  const handleEventSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true);
    setError("");
    try {
      const app = await api.createApp(editing.name, editing.id);
      navigate("/apps/" + app.id);
    } catch (failure) { setError(workflowError(failure)); }
    finally { setBusy(false); }
  };

  const handleEventDelete = async (app: ListedApp) => {
    if (!window.confirm("Delete " + app.name + "?")) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteApp(app.id);
      setApps(items => items.filter(item => item.id !== app.id));
      if (editing?.id === app.id) setEditing(undefined);
    } catch (failure) { setError(workflowError(failure)); }
    finally { setBusy(false); }
  };

  const handleEventRemoveDeployment = async (deployment: DeploymentStatus) => {
    if (!window.confirm(`Remove ${deployment.name}? Its schedule or listener will stop and its apps will be deleted. Saved results will be kept.`)) return;
    setBusy(true);
    setError("");
    try {
      await api.removeDeployment(deployment.id);
      setDeployments(items => items.filter(item => item.id !== deployment.id));
      setApps(items => items.filter(item => item.deploymentId !== deployment.id));
      if (choosing === deployment.id) setChoosing(undefined);
      if (editing?.id === deployment.id) setEditing(undefined);
    } catch (failure) { setError(workflowError(failure)); }
    finally { setBusy(false); }
  };

  const handleEventRollback = async (deployment: DeploymentStatus) => {
    const effect = deployment.previousVersion
      ? "The previous captured version will take over once it passes its health check."
      : "The listener or schedule will stop and its port will be released.";
    if (!window.confirm(`Roll back ${deployment.name}? ${effect}`)) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.rollbackDeployment(deployment.id);
      setDeployments(items => items.map(item => item.id === result.id ? { ...item, ...result } : item));
      if (deploying(result.phase)) navigate("/deployments/" + result.id);
    } catch (failure) { setError(workflowError(failure)); }
    finally { setBusy(false); }
  };

  const visible = deployments.filter(item => (filter === "all" || group(item.phase) === filter) &&
    [item.name, item.canvasName, item.workPool, item.port].some(value => String(value ?? "").toLowerCase().includes(query.trim().toLowerCase())));

  return <div className="flex h-dvh bg-[var(--secondary-color)]">
    <Sidebar page="apps" />
    <main className="min-w-0 flex-1 overflow-auto p-4 sm:p-8">
      <section className="mx-auto mt-3 max-w-6xl p-2 sm:p-6">
        <header className="mb-5 border-b border-sky-200 pb-5">
          <Header title="Deployments" category="App Builder" />
          <p className="mt-2 text-sm text-slate-600">Inspect Prefect runs, manage app deployments, and restore previous versions.</p>
        </header>
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Filter by deployment status">
          {filters.map(({ id, label, icon: Icon, colour }) => <button key={id} type="button" aria-pressed={filter === id}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${filter === id ? "border-sky-300 bg-sky-100/80" : "border-sky-100 bg-white/75 hover:bg-white"} ${colour}`}
            onClick={() => setFilter(id)}><Icon aria-hidden="true" /><span>{label}</span>
            <strong className="tabular-nums">{id === "all" ? deployments.length : deployments.filter(item => group(item.phase) === id).length}</strong>
          </button>)}
        </div>
        <label className="mb-4 flex items-center gap-2 rounded-xl border border-sky-200 bg-white/80 px-3 py-2 text-slate-500 focus-within:border-sky-500">
          <LuSearch aria-hidden="true" />
          <input type="search" className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none" aria-label="Search deployments"
            placeholder="Search by deployment, canvas, work pool, or port" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        {error && <p className="mb-4 text-red-700" role="alert">{error}</p>}
        {editing && <form onSubmit={handleEventSave} className="mb-4 flex flex-wrap items-end gap-2 rounded-xl bg-sky-50 p-3">
          <label className="text-sm">App name
            <input autoFocus required maxLength={100} className="ml-2 max-w-full rounded border border-slate-300 px-2 py-1"
              value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} />
          </label>
          <button className={action} disabled={busy || !editing.name.trim()}>Create app</button>
          <button type="button" className={action} disabled={busy} onClick={() => setEditing(undefined)}>Cancel</button>
        </form>}
        {loaded && !deployments.length && <EmptyList title="No deployments yet. Deploy a workflow to build an app." />}
        {!visible.length && (!loaded || deployments.length > 0) && <p className="rounded-xl border border-sky-100 bg-white/75 p-4 text-sm text-slate-600">
          {!loaded ? "Loading deployments…" : "No deployments match these filters."}
        </p>}
        {!!visible.length && <div className="divide-y divide-sky-100 overflow-hidden rounded-2xl border border-sky-200/80 bg-white/75 shadow-sm backdrop-blur-md">
          <div className="hidden grid-cols-[minmax(0,1.25fr)_minmax(120px,.55fr)_minmax(140px,.7fr)_24rem] gap-4 bg-sky-50/70 px-4 py-2 text-xs font-medium text-slate-600 xl:grid">
            <span>Deployment</span><span>Status</span><span>Last deployed</span><span className="text-right">Actions</span>
          </div>
          {visible.map(deployment => {
            const inProgress = deploying(deployment.phase);
            const healthy = deployment.phase === "ready";
            const broken = group(deployment.phase) === "failed";
            const date = deployment.deployedAt ?? deployment.createdAt;
            const tone = healthy ? "bg-emerald-100 text-emerald-800" : broken ? "bg-rose-100 text-rose-800"
              : inProgress ? "bg-sky-100 text-blue-800" : "bg-slate-100 text-slate-700";
            const links = [
              { label: "Prefect flow", icon: LuGitFork, url: deployment.prefectFlowUrl },
              { label: "Prefect deployment", icon: LuPackage, url: deployment.prefectDeploymentUrl },
              { label: "Prefect run", icon: LuCirclePlay, url: deployment.prefectRunUrl },
              { label: "OpenAPI Docs", icon: LuBookOpen, url: deployment.docsUrl },
            ];
            return <article key={deployment.id}>
              <div className="grid items-center gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1.25fr)_minmax(120px,.55fr)_minmax(140px,.7fr)_24rem] xl:gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700"><LuServer aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <h2 className="break-words font-semibold text-slate-800">{deployment.name}</h2>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1"><LuWorkflow aria-hidden="true" />{deployment.canvasName ?? "Canvas unavailable"}</span>
                      <span className="inline-flex items-center gap-1"><LuNetwork aria-hidden="true" />{deployment.workPool ?? "modelos-process"}</span>
                      <span className="inline-flex items-center gap-1">{deployment.mode === "http" ? <LuZap aria-hidden="true" /> : <LuClock3 aria-hidden="true" />}
                        {deployment.mode === "http" ? "Port " + deployment.port : "Scheduled"}</span>
                    </div>
                  </div>
                </div>
                <span role="status" className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}>
                  {inProgress ? <LoadingSpinner size={14} strokeWidth={2} /> : healthy ? <LuCircleCheck /> : broken ? <LuCircleX /> : <LuMinus />}
                  {statusLabel[deployment.phase]}
                </span>
                <div className="flex items-center gap-1.5 text-xs text-slate-600" title={deployment.deployedAt ? "Deployed at" : "Created at"}>
                  <LuClock3 aria-hidden="true" />
                  {date ? <time dateTime={date}>{formatDate(date)}</time> : formatDate()}
                </div>
                <div role="group" aria-label={deployment.name + " actions"} className="flex flex-wrap gap-1.5 xl:justify-end">
                  <Link className={iconAction} to={"/deployments/" + deployment.id} title="View logs" aria-label="View logs"><LuFileText /></Link>
                  {links.map(({ label, icon: Icon, url }) => url && <a key={label} className={iconAction} href={url}
                    target="_blank" rel="noreferrer" title={label} aria-label={label}><Icon /></a>)}
                  <span className="mx-0.5 self-stretch border-l border-sky-100" aria-hidden="true" />
                  <button className={iconAction} type="button" disabled={busy || !healthy} title="Build App" aria-label="Build App"
                    onClick={() => setEditing({ id: deployment.id, name: deployment.name })}><LuPlus /></button>
                  <button className={iconAction} type="button" disabled={busy || !apps.some(app => app.deploymentId === deployment.id)}
                    title="Edit App" aria-label="Edit App" aria-expanded={choosing === deployment.id}
                    onClick={() => setChoosing(choosing === deployment.id ? undefined : deployment.id)}><LuPencil /></button>
                  <button className={iconAction} type="button" disabled={busy || inProgress || deployment.phase === "stopped"}
                    title="Rollback" aria-label="Rollback" onClick={() => void handleEventRollback(deployment)}><LuRotateCcw /></button>
                  <button className={iconAction + " hover:text-rose-700"} type="button" disabled={busy || inProgress}
                    title="Remove deployment" aria-label="Remove deployment" onClick={() => void handleEventRemoveDeployment(deployment)}><LuTrash2 /></button>
                </div>
              </div>
              {deployment.error && <p className="bg-rose-50/55 px-4 py-2 text-sm text-slate-700">{deployment.error}</p>}
              {choosing === deployment.id && <div className="space-y-2 bg-sky-50/70 px-4 py-3" aria-label="Choose app to edit">
                {apps.filter(app => app.deploymentId === deployment.id).map(app => <div key={app.id} className="flex items-center justify-between gap-2">
                  <Link className="text-sm text-blue-700 hover:underline" to={"/apps/" + app.id}>{app.name}</Link>
                  <button className={iconAction} type="button" disabled={busy} title="Delete app" aria-label={"Delete " + app.name}
                    onClick={() => void handleEventDelete(app)}><LuTrash2 /></button>
                </div>)}
              </div>}
              {!!deployment.history?.length && <details className="border-t border-sky-100 bg-sky-50/35 px-4 py-2.5 text-sm">
                <summary className="cursor-pointer text-slate-700"><LuHistory className="mr-2 inline" />Version history</summary>
                <ul className="mt-2 space-y-1">{deployment.history.map((version, index) => <li key={index} className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/60 px-3 py-2">
                  <span>{version.name}</span><span className="text-slate-500">{formatDate(version.deployedAt)}</span>
                </li>)}</ul>
              </details>}
            </article>;
          })}
        </div>}
      </section>
    </main>
  </div>;
}
