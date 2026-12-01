import * as React from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Responsive, WidthProvider, type Layout } from "react-grid-layout";
import { FaPlayCircle, FaSignOutAlt } from "react-icons/fa";
import { LuChartLine, LuExternalLink, LuLayoutGrid, LuMaximize, LuPencil, LuPlus, LuSave, LuTrash2 } from "react-icons/lu";
import { Dialog, DialogActions, DialogContent, DialogTitle } from "@mui/material";
import { cardSurfaces, controlKey, type AppControl, type AppPlot, type SavedApp } from "../../../../shared/apps";
import { validateValue } from "../../../../shared/dsl";
import type { DeploymentStatus } from "../../../../shared/deployment";
import Sidebar from "../../components/sidebar/Sidebar";
import OptionSelectorButton from "../../components/buttons/OptionSelectorButton";
import LoadingSpinner from "../../components/animated_components/LoadingSpinner";
import toastFactory, { MessageSeverity } from "../../components/alerts/ToastMessage";
import SpeedDial from "../../components/buttons/SpeedDial";
import { workflowError } from "../../models/WorkflowInterface";
import DeploymentPlot from "./DeploymentPlot";
import VariableCardComponent from "../../components/cards/VariableCardComponent";
import VariablesCardComponent, { MAX_VARIABLE_ROWS } from "../../components/cards/VariablesCardComponent";
import PortLabel from "../data_stream_designer/components/cards/PortLabel";
import { availableTraces, traceKey, useAppData } from "./appData";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";

const GridLayout = WidthProvider(Responsive);
const columns = { lg: 12, md: 8, sm: 4 };
const breakpoints = { lg: 1024, md: 640, sm: 0 };
const action = "rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-sky-50 disabled:opacity-50";
const icon = "rounded-full p-2 text-slate-600 hover:bg-sky-100";
const defaultRange = { min: 0, max: 100, step: 1 };
const surfaceClasses = {
  white: "border border-slate-200 bg-white shadow-sm",
  glass: "border border-white/80 bg-white/45 shadow-sm backdrop-blur-md",
  canvas: "bg-transparent",
};

function controlsFor(app: SavedApp, deployment: DeploymentStatus) {
  const existing = new Map(app.controls.map(control => [controlKey(control.sourceId, control.port), control]));
  return Object.values(deployment.inputs).flatMap(input => {
    const sourceId = input.sourceId ?? input.name;
    return Object.entries(input.ports).map(([port, shape]) => {
      const saved = existing.get(controlKey(sourceId, port));
      if (saved && JSON.stringify(saved.shape) === JSON.stringify(shape)) return saved;
      return { sourceId, port, shape, label: input.labels?.[port] || port, hidden: saved?.hidden ?? false,
        value: input.defaults?.[port], range: input.ranges?.[port] };
    });
  });
}

function ControlField({ control, disabled, onChange, onJsonError }: {
  control: AppControl; disabled: boolean; onChange: (value: AppControl["value"]) => void; onJsonError: (invalid: boolean) => void;
}) {
  const [json, setJson] = React.useState<string>();
  const field = "w-full rounded border border-slate-300 bg-white px-2 py-1";
  const label = control.label;
  if (control.shape === "boolean") return <label className="flex gap-2">
    <input type="checkbox" checked={control.value === true} disabled={disabled}
      onChange={event => onChange(event.target.checked)} />{label}
  </label>;
  if (control.shape === "integer" || control.shape === "number") return <label className="block">
    <span className="sr-only">{label}</span>
    {control.range && <input className="w-full" type="range" aria-label={label + " slider"} disabled={disabled}
      min={control.range.min} max={control.range.max} step={control.range.step}
      value={typeof control.value === "number" ? control.value : control.range.min}
      onChange={event => onChange(event.target.valueAsNumber)} />}
    <input className={field} type="number" disabled={disabled} step={control.shape === "integer" ? 1 : "any"}
      value={typeof control.value === "number" ? control.value : ""}
      onChange={event => onChange(event.target.value === "" ? undefined : event.target.valueAsNumber)} />
  </label>;
  if (control.shape === "string") return <input className={field} aria-label={label} disabled={disabled}
    value={typeof control.value === "string" ? control.value : ""} onChange={event => onChange(event.target.value)} />;
  if (control.shape === "null") return <button type="button" className={action} disabled={disabled} onClick={() => onChange(null)}>
    {control.value === null ? "Null" : "Set null"}
  </button>;
  return <textarea className={field} aria-label={label} disabled={disabled} rows={3}
    value={json ?? (control.value === undefined ? "" : JSON.stringify(control.value))}
    onChange={event => {
      setJson(event.target.value);
      try { onChange(JSON.parse(event.target.value)); onJsonError(false); }
      catch { onJsonError(true); }
    }} />;
}

export default function AppEditorPage({ editing = false }: { editing?: boolean }) {
  const { appId } = useParams();
  const navigate = useNavigate();
  const { api, app, setApp, deployment, data, setData, error } = useAppData(appId);
  const [busy, setBusy] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [descriptionDraft, setDescriptionDraft] = React.useState<string>();
  const [actionError, setActionError] = React.useState("");
  const [breakpoint, setBreakpoint] = React.useState("lg");
  const [viewportHeight, setViewportHeight] = React.useState(window.innerHeight);
  const [editingControl, setEditingControl] = React.useState<string>();
  const [selectedPorts, setSelectedPorts] = React.useState<Record<string, string>>({});
  const [invalidJson, setInvalidJson] = React.useState<Record<string, boolean>>({});
  const controls = app && deployment ? controlsFor(app, deployment) : [];
  const visibleControls = deployment?.mode === "http" ? controls : [];
  const fitted = app?.fitToContent ?? false;
  React.useEffect(() => {
    if (!fitted) return;
    const resize = () => setViewportHeight(window.innerHeight);
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [fitted]);
  const surface = app?.cardSurface ?? "white";
  const cardClass = surfaceClasses[surface];
  const widgets = new Map<string, { source?: DeploymentStatus["inputs"][string]; members: AppControl[] }>();
  for (const control of visibleControls.filter(item => !item.hidden)) {
    const source = Object.values(deployment?.inputs ?? {}).find(item => (item.sourceId ?? item.name) === control.sourceId);
    const id = source?.control === "variables" ? controlKey(control.sourceId, "") : controlKey(control.sourceId, control.port);
    const widget = widgets.get(id);
    if (widget) widget.members.push(control);
    else widgets.set(id, { source, members: [control] });
  }
  const tiles = [...(app?.plots ?? []).map(plot => ({ id: plot.id, w: Infinity, h: 9 })),
    ...Array.from(widgets, ([id, { source }]) => ({
      id, w: source?.control === "variables" ? 5 : 4, h: source?.control ? 11 : 5,
    }))];
  const layouts = Object.fromEntries(Object.entries(columns).map(([key, count]) => [key, tiles.map((tile, index) => {
    const saved = app?.layout[key]?.find(item => item.i === tile.id);
    const dial = widgets.get(tile.id)?.source?.control === "dial";
    const fallback = { i: tile.id, x: 0, y: index * 11, w: Math.min(tile.w, count), h: tile.h };
    if (dial) return { ...fallback, x: Math.min(saved?.x ?? 0, count - fallback.w), y: saved?.y ?? fallback.y, isResizable: false };
    return saved ?? fallback;
  })]));
  const fittedColumns: Record<string, number> = { ...columns };
  if (fitted) for (const [key, items] of Object.entries(layouts)) {
    if (!items.length) continue;
    const left = Math.min(...items.map(item => item.x));
    const top = Math.min(...items.map(item => item.y));
    fittedColumns[key] = Math.max(...items.map(item => item.x + item.w)) - left;
    layouts[key] = items.map(item => ({ ...item, x: item.x - left, y: item.y - top }));
  }
  const fittedRows = Math.max(1, ...(layouts[breakpoint] ?? []).map(item => item.y + item.h));
  const rowHeight = fitted ? Math.max(24, Math.floor((viewportHeight - 88 - fittedRows * 10) / fittedRows)) : 30;

  const handleEventSave = async (next: SavedApp, target?: string, confirm = false) => {
    setBusy(true);
    setActionError("");
    try {
      setApp(await api.saveApp(next));
      if (confirm) toastFactory("App saved", MessageSeverity.SUCCESS);
      if (target) navigate(target);
      return true;
    } catch (failure) { setActionError(workflowError(failure)); return false; }
    finally { setBusy(false); }
  };

  const handleEventLayout = (layout: Layout[]) => {
    if (!editing || !app || busy || fitted) return;
    const geometry = layout.map(({ i, x, y, w, h }) => ({ i, x, y, w, h }));
    void handleEventSave({ ...app, controls, layout: { ...app.layout, [breakpoint]: geometry } });
  };

  const handleEventControl = (control: AppControl) => {
    if (!app) return;
    const key = controlKey(control.sourceId, control.port);
    setApp({ ...app, controls: controls.map(item => controlKey(item.sourceId, item.port) === key ? control : item) });
  };

  const handleEventRun = async () => {
    if (!app || !deployment || busy) return;
    setActionError("");
    const inputs: Record<string, Record<string, unknown>> = {};
    for (const [route, source] of Object.entries(deployment.inputs)) {
      const values: Record<string, unknown> = {};
      for (const [port, shape] of Object.entries(source.ports)) {
        const sourceId = source.sourceId ?? source.name;
        const control = controls.find(item => item.sourceId === sourceId && item.port === port);
        const compatible = control && JSON.stringify(control.shape) === JSON.stringify(shape);
        const value = compatible && !control.hidden ? control.value : source.defaults?.[port];
        const poweredOff = source.control === "dial" && value === null;
        if ((!control?.hidden && invalidJson[controlKey(sourceId, port)]) || value === undefined || (!poweredOff && validateValue(shape, value).length)) {
          setActionError(source.name + "." + port + " needs a valid value.");
          return;
        }
        values[port] = value;
      }
      inputs[route] = values;
    }
    setBusy(true);
    setRunning(true);
    try {
      setData(await api.runDeployment(deployment.id, inputs));
    } catch (failure) { setActionError(workflowError(failure)); }
    finally { setRunning(false); setBusy(false); }
  };

  const handleEventAddPlot = () => {
    if (!app || !deployment || busy) return;
    const plot: AppPlot = { id: crypto.randomUUID(), name: "Plot " + (app.plots.length + 1),
      type: deployment.mode === "http" ? "bar" : "area", traces: [], xLabel: "", yLabel: "", xScale: "linear", yScale: "linear" };
    void handleEventSave({ ...app, controls, plots: [...app.plots, plot] }, "/apps/" + app.id + "/plots/" + plot.id);
  };

  return <div className="flex h-dvh bg-[var(--secondary-color)]">
    <Sidebar page={editing ? "apps" : "home"} />
    <main className="relative min-w-0 flex-1 overflow-auto px-3 pb-24 pt-4 sm:px-7">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 bg-[var(--secondary-color)] px-2 pb-2">
        <h1 className="min-w-0 truncate text-lg font-semibold text-slate-700">{app?.name ?? "App"}</h1>
        {app && <div className="ml-auto flex flex-wrap items-center gap-2">
          {!editing && <button className={action + " inline-flex items-center gap-2"} type="button"
            onClick={() => navigate("/")}>
            <LuLayoutGrid aria-hidden="true" /> App Gallery
          </button>}
          {editing && <>
            <button className={action} type="button" title="Change App" aria-label="Change App" onClick={() => navigate("/apps")}><FaSignOutAlt /></button>
            <button className={`${action} ${fitted ? "bg-sky-100" : ""}`} type="button" disabled={busy}
              title={fitted ? "Return to layout editing" : "Fit to content"} aria-label="Fit to content" aria-pressed={fitted}
              onClick={() => setApp({ ...app, fitToContent: !fitted })}><LuMaximize /></button>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <span className="sr-only">Card appearance</span>
              <select className={action} aria-label="Card appearance" disabled={busy} value={surface}
                onChange={event => setApp({ ...app, cardSurface: cardSurfaces.find(item => item === event.target.value) })}>
                <option value="white">White cards</option><option value="glass">Glassy cards</option><option value="canvas">Canvas colour</option>
              </select>
            </label>
          </>}
          {deployment?.mode === "http" && <OptionSelectorButton primary disabled={busy || deployment.phase !== "ready"} options={[{
            name: "Run", icon: running ? <LoadingSpinner light size={17} strokeWidth={2} className="ml-3" />
              : <FaPlayCircle className="ml-3" />, sideEffect: handleEventRun,
          }]} />}
        </div>}
      </header>
      {(actionError || error) && <p role="alert" className="m-2 text-sm text-red-700">{actionError || error}</p>}
      {app && deployment && <>
        {editing && visibleControls.some(control => control.hidden) && <div className="m-2 flex flex-wrap gap-2">
          {visibleControls.filter(control => control.hidden).map(control => <button key={controlKey(control.sourceId, control.port)} className={action}
            onClick={() => void handleEventSave({ ...app, controls: controls.map(item => item === control ? { ...item, hidden: false } : item) })}>Restore {control.label}</button>)}
        </div>}
        <GridLayout className="layout" breakpoints={breakpoints} cols={fittedColumns} layouts={layouts} rowHeight={rowHeight}
          onBreakpointChange={setBreakpoint} onDragStop={handleEventLayout} onResizeStop={handleEventLayout}
          draggableHandle=".app-widget-grip" draggableCancel="button,input,textarea,select" isDraggable={editing && !busy && !fitted} isResizable={editing && !busy && !fitted}>
          {app.plots.map(plot => {
            const choices = availableTraces(deployment, data);
            const missing = plot.traces.some(trace => !choices.some(choice => choice.key === traceKey(trace.outputId, trace.path)
              && (!trace.shape || JSON.stringify(trace.shape) === JSON.stringify(choice.shape))));
            return <article key={plot.id} className={`flex min-w-0 flex-col overflow-hidden rounded-xl ${cardClass}`}>
              <header className="app-widget-grip flex cursor-move items-center justify-between gap-2 px-3 py-2">
                <h2 className="truncate text-sm font-semibold text-slate-700">{plot.name}</h2>
                {editing && <div className="flex">
                  <button className={icon} aria-label={"Edit " + plot.name} onMouseDown={event => event.stopPropagation()}
                    onClick={() => void handleEventSave({ ...app, controls }, "/apps/" + app.id + "/plots/" + plot.id)}><LuPencil /></button>
                  <button className={icon} aria-label={"Delete " + plot.name} onMouseDown={event => event.stopPropagation()}
                    onClick={() => void handleEventSave({ ...app, controls, plots: app.plots.filter(item => item.id !== plot.id) })}><LuTrash2 /></button>
                </div>}
              </header>
              {editing && missing && <p className="px-3 text-xs text-amber-800">Edit this plot to repair a changed output binding.</p>}
              <DeploymentPlot plot={plot} deployment={deployment} data={data} transparent={surface !== "white"} />
            </article>;
          })}
          {Array.from(widgets, ([widgetId, { source, members }]) => {
            const control = members.find(item => item.port === selectedPorts[widgetId]) ?? members[0];
            const key = controlKey(control.sourceId, control.port);
            const range = control.range ?? source?.ranges?.[control.port] ?? defaultRange;
            const values = Array.isArray(control.value) ? control.value : [];
            const dialValue = typeof control.value === "number" ? control.value : 0;
            const handleEventRange = (update: Partial<typeof range>) => {
              const next = { ...range, ...update };
              if (next.min < next.max && next.step > 0) handleEventControl({ ...control, range: next });
            };
            const name = source?.name ?? control.label;
            const handleEventRemove = () => void handleEventSave({ ...app, controls: controls.map(item =>
              members.includes(item) ? { ...item, hidden: true } : item) });
            const header = <div className={`app-widget-grip flex items-center justify-between gap-2 ${editing ? "cursor-move" : ""}`}>
              <h2 className="min-w-0 flex-1 truncate text-center text-[#76889a]">{name}</h2>
              {editing && <>
                <button className={icon} aria-label={"Configure " + control.label}
                  onClick={() => setEditingControl(editingControl === key ? undefined : key)}><LuPencil /></button>
                <button className={icon} aria-label={"Remove " + name} onClick={handleEventRemove}><LuTrash2 /></button>
              </>}
            </div>;
            return <article key={widgetId} className={`min-w-0 overflow-auto ${source?.control ? "" : "rounded-xl p-3 " + cardClass}`}>
              <fieldset disabled={busy} className={`h-full min-w-0 text-sm ${busy ? "pointer-events-none" : ""}`}>
                {source?.control === "dial" ? <VariableCardComponent
                    surfaceClassName={surface === "white" ? undefined : cardClass}
                    name={<span className={`app-widget-grip ${editing ? "cursor-move" : ""}`}><PortLabel name={control.label} shape={control.shape} direction="output" /></span>}
                    min={range.min} max={range.max} stepSize={range.step} value={dialValue}
                    action={editing ? <button className="absolute flex h-[45px] w-[45px] translate-y-[200%] items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-red-100 hover:text-red-700"
                      type="button" aria-label={"Remove " + name} onClick={handleEventRemove}><LuTrash2 /></button> : false}
                    onValueChange={value => handleEventControl({ ...control, value })}
                    onMinChange={min => handleEventRange({ min })} onMaxChange={max => handleEventRange({ max })}
                    onStepSizeChange={step => handleEventRange({ step })} />
                  : source?.control === "variables" ? <VariablesCardComponent
                    fillContainer
                    surfaceClassName={cardClass}
                    header={<>{header}{editingControl === key && editing && <input aria-label="Control label"
                      className="w-full rounded border border-slate-300 px-2 py-1" value={control.label}
                      onChange={event => handleEventControl({ ...control, label: event.target.value })} />}</>}
                    variables={members.map(item => {
                      const entries = Array.isArray(item.value) ? item.value : [];
                      const bounds = item.range ?? source.ranges?.[item.port] ?? defaultRange;
                      return { port: item.port, name: item.label, values: entries, min: bounds.min, max: bounds.max,
                        label: <span className="inline-flex items-center gap-1"><PortLabel name={item.label} shape={item.shape} direction="output" />
                          <span className="text-xs text-gray-400">({entries.length})</span></span> };
                    })}
                    activePort={control.port} previewCount={100}
                    onEventSelect={port => setSelectedPorts(previous => ({ ...previous, [widgetId]: port }))}
                    onEventFill={(_, value) => handleEventControl({ ...control, value: values.map(() => value) })}
                    onEventLengthChange={(_, length) => {
                      if (Number.isInteger(length) && length >= 0 && length <= MAX_VARIABLE_ROWS)
                        handleEventControl({ ...control, value: Array.from({ length }, (_, index) => index < values.length ? values[index] : 0) });
                    }}
                    onEventBoundsChange={(_, bound, value) => handleEventRange({ [bound]: value })} />
                  : <>{header}<ControlField key={JSON.stringify(control.shape)} control={control} disabled={busy}
                    onChange={value => handleEventControl({ ...control, value })}
                    onJsonError={invalid => setInvalidJson(current => ({ ...current, [key]: invalid }))} /></>}
                {editing && !source?.control && editingControl === key && <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input aria-label="Control label" className="w-full rounded border border-slate-300 px-2 py-1" value={control.label}
                    onChange={event => handleEventControl({ ...control, label: event.target.value })} />
                </div>}
              </fieldset>
            </article>;
          })}
        </GridLayout>
        {editing && <div className="fixed bottom-[15px] right-[30px] z-10">
          <SpeedDial actions={[
            { name: "Change App", icon: <FaSignOutAlt />, sideEffect: () => navigate("/apps") },
            { name: "Add plot", icon: <LuChartLine />, sideEffect: handleEventAddPlot },
            { name: "Edit description", icon: <LuPencil />, sideEffect: () => { setActionError(""); setDescriptionDraft(app.description ?? ""); } },
            { name: "Save App", icon: <LuSave />, sideEffect: () => { if (!busy) void handleEventSave({ ...app, controls }, undefined, true); } },
            ...(deployment.docsUrl ? [{ name: "OpenAPI Docs", icon: <LuExternalLink />,
              sideEffect: () => window.open(deployment.docsUrl, "_blank", "noopener,noreferrer") }] : []),
          ]} />
        </div>}
      </>}
      {!app && !error && <p className="m-2 flex items-center gap-2 text-sm text-slate-500"><LuPlus /> Loading app…</p>}
      {editing && app && <Dialog open={descriptionDraft !== undefined} onClose={() => setDescriptionDraft(undefined)} fullWidth maxWidth="sm">
        <form onSubmit={event => {
          event.preventDefault();
          if (busy) return;
          const description = descriptionDraft?.trim();
          void handleEventSave({ ...app, controls, description }, undefined, true).then(saved => { if (saved) setDescriptionDraft(undefined); });
        }}>
          <DialogTitle>Gallery description</DialogTitle>
          <DialogContent>
            {actionError && <p role="alert" className="mb-2 text-sm text-red-700">{actionError}</p>}
            <label className="block text-sm text-slate-700">What does this app do?
              <textarea autoFocus maxLength={240} rows={3} className="mt-2 block w-full rounded-md border border-slate-300 p-2"
                value={descriptionDraft ?? ""} onChange={event => setDescriptionDraft(event.target.value)} />
            </label>
            <p className="mt-1 text-right text-xs text-slate-500">{descriptionDraft?.length ?? 0} / 240</p>
          </DialogContent>
          <DialogActions>
            <button type="button" className={action} onClick={() => setDescriptionDraft(undefined)}>Cancel</button>
            <button type="submit" className={action} disabled={busy}>Save description</button>
          </DialogActions>
        </form>
      </Dialog>}
    </main>
  </div>;
}
