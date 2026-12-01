import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { MenuItem, TextField } from "@mui/material";
import { LuSave } from "react-icons/lu";
import { plotTypes, type AppPlot } from "../../../../shared/apps";
import Sidebar from "../../components/sidebar/Sidebar";
import Header from "../../components/header/Header";
import SpeedDial from "../../components/buttons/SpeedDial";
import { workflowError } from "../../models/WorkflowInterface";
import DeploymentPlot from "./DeploymentPlot";
import { availableTraces, traceKey, useAppData } from "./appData";

export default function PlotBuilderPage() {
  const { appId, plotId } = useParams();
  const navigate = useNavigate();
  const { api, app, deployment, data, error } = useAppData(appId);
  const [draft, setDraft] = React.useState<AppPlot>();
  const [activeTrace, setActiveTrace] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState("");
  React.useEffect(() => {
    setDraft(app?.plots.find(plot => plot.id === plotId));
    setActiveTrace("");
  }, [app, plotId]);

  const traces = deployment ? availableTraces(deployment, data) : [];
  const selected = draft?.traces.find(trace => traceKey(trace.outputId, trace.path) === activeTrace);
  const back = "/apps/" + appId;
  const handleEventSave = async () => {
    if (!app || !draft || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await api.saveApp({ ...app, plots: app.plots.map(plot => plot.id === draft.id ? draft : plot) });
      navigate(back);
    } catch (failure) { setSaveError(workflowError(failure)); }
    finally { setSaving(false); }
  };

  const handleEventToggleTrace = (key: string) => {
    if (!draft || !key) return;
    const existing = draft.traces.some(trace => traceKey(trace.outputId, trace.path) === key);
    const trace = traces.find(item => item.key === key);
    if (existing) {
      setDraft({ ...draft, traces: draft.traces.filter(item => traceKey(item.outputId, item.path) !== key) });
      if (activeTrace === key) setActiveTrace("");
    } else if (trace) {
      setDraft({ ...draft, traces: [...draft.traces, { outputId: trace.outputId, path: trace.path, shape: trace.shape, color: "#0284c7" }] });
      setActiveTrace(key);
    }
  };

  return <div className="flex h-dvh bg-[var(--secondary-color)]">
    <Sidebar page="apps" />
    <main className="relative flex min-w-0 flex-1 flex-col gap-4 overflow-auto p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <Header category="Plot Builder" title={draft?.name ?? "Edit plot"} />
        <div className="flex gap-3 text-sm text-blue-700">
          <Link to={back}>Back to app</Link>
          <button type="button" disabled={!draft || saving} onClick={() => void handleEventSave()}>Save plot</button>
        </div>
      </header>
      {(saveError || error || (app && !draft)) && <p role="alert" className="text-red-700">{saveError || error || "Plot not found"}</p>}
      {draft && deployment && <>
        <div className="mx-auto flex w-full flex-wrap justify-between gap-3 lg:w-[85%]">
          <TextField size="small" label="Plot name" value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} />
          <TextField select size="small" label="Toggle a trace" value="" className="min-w-40" onChange={event => handleEventToggleTrace(event.target.value)}>
            <MenuItem value="" disabled>Select an output</MenuItem>
            {traces.map(trace => <MenuItem key={trace.key} value={trace.key}>
              {draft.traces.some(item => traceKey(item.outputId, item.path) === trace.key) ? "● " : "○ "}{trace.label}
            </MenuItem>)}
            {draft.traces.filter(trace => !traces.some(choice => choice.key === traceKey(trace.outputId, trace.path)))
              .map(trace => <MenuItem key={traceKey(trace.outputId, trace.path)} value={traceKey(trace.outputId, trace.path)}>Remove unavailable trace</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Active trace" value={activeTrace} className="min-w-40" onChange={event => setActiveTrace(event.target.value)}>
            <MenuItem value="">All traces</MenuItem>
            {draft.traces.map(trace => {
              const key = traceKey(trace.outputId, trace.path);
              return <MenuItem key={key} value={key}>{traces.find(item => item.key === key)?.label ?? "Unavailable trace"}</MenuItem>;
            })}
          </TextField>
          <TextField select size="small" label="Plot type" value={draft.type === "indicator" ? draft.type : selected?.type ?? draft.type} className="min-w-32"
            onChange={event => {
              const type = event.target.value as AppPlot["type"];
              if (type === "indicator") {
                setDraft({ ...draft, type });
                setActiveTrace("");
              } else if (selected && draft.type !== "indicator") {
                setDraft({ ...draft, traces: draft.traces.map(trace => trace === selected ? { ...trace, type } : trace) });
              } else setDraft({ ...draft, type });
            }}>
            {plotTypes.map(type => <MenuItem key={type} value={type}>{type === "indicator" ? "Indicator" : type}</MenuItem>)}
          </TextField>
          {selected && <label className="flex items-center gap-2 text-sm">Trace colour
            <input type="color" value={selected.color} onChange={event => setDraft({
              ...draft, traces: draft.traces.map(trace => trace === selected ? { ...trace, color: event.target.value } : trace),
            })} />
          </label>}
        </div>
        <div className="flex min-h-[320px] flex-1 flex-col rounded-xl bg-white p-2 shadow-sm">
          <DeploymentPlot plot={draft} deployment={deployment} data={data} />
        </div>
        {!draft.traces.length && <p className="text-center text-sm text-slate-600">Showing all available numeric traces.</p>}
        {draft.type !== "indicator" && <div className="flex flex-wrap justify-evenly gap-3 pb-12">
          {(["x", "y"] as const).map(axis => <div className="flex flex-wrap gap-2" key={axis}>
            <TextField size="small" label={axis.toUpperCase() + " axis label"} value={draft[axis + "Label" as "xLabel" | "yLabel"]}
              onChange={event => setDraft({ ...draft, [axis + "Label"]: event.target.value })} />
            <TextField select size="small" label={axis.toUpperCase() + " scale"} value={draft[axis + "Scale" as "xScale" | "yScale"]}
              onChange={event => setDraft({ ...draft, [axis + "Scale"]: event.target.value })}>
              <MenuItem value="linear">Linear</MenuItem><MenuItem value="log">Log</MenuItem>
            </TextField>
          </div>)}
        </div>}
        <div className="fixed bottom-5 right-6">
          <SpeedDial actions={[{ name: "Save plot", icon: <LuSave />, sideEffect: () => void handleEventSave() }]} />
        </div>
      </>}
    </main>
  </div>;
}
