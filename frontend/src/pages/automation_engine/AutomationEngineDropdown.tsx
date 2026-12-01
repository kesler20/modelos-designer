import * as React from "react";
import Header from "../../components/header/Header";
import { MdOutlineCloseFullscreen, MdOutlineOpenInFull } from "react-icons/md";
import { LuBookOpen, LuExternalLink, LuSearch } from "react-icons/lu";
import type { DeploymentEvent, DeploymentStatus } from "../../../../shared/deployment";

const statusLabels = {
  registering: "Registering deployment",
  waiting: "Waiting for the Process worker",
  starting: "Checking readiness",
  ready: "Ready",
  failed: "Deployment failed",
  crashed: "Deployment crashed",
  stopped: "Deployment stopped",
};

export default function AutomationEngineDropDown(props: {
  deployment?: DeploymentStatus;
  error: string;
  openPanel: boolean;
  onTogglePanel: () => void;
}) {
  const { deployment } = props;
  const [filter, setFilter] = React.useState("");
  const phase = deployment?.phase ?? "registering";
  const docsUrl = deployment?.docsUrl;
  const events: DeploymentEvent[] = deployment?.events?.length ? deployment.events : deployment ? [
    { timestamp: deployment.createdAt ?? "", level: phase === "failed" || phase === "crashed" ? "error" : "info",
      message: deployment.error ?? statusLabels[phase] },
  ] : [];
  const latestError = deployment?.error;
  const timeline: DeploymentEvent[] = latestError && !events.some(event => event.message === latestError)
    ? [...events, { timestamp: "", level: "error", message: latestError }] : events;
  const visible = timeline.filter(event => `${event.level} ${event.message}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const action = "inline-flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 px-3 text-sm font-medium text-slate-700 hover:bg-gray-100";
  return <div className="flex justify-center px-3 sm:px-0">
    <section aria-label="Deployment summary" className="min-w-0 w-full rounded-t-lg border border-gray-300 bg-white text-slate-700 shadow-xl sm:w-[80%]">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Header title={deployment?.name ?? "Deployment"} category="Automation Run" className="min-w-0 break-words" />
        <div className="flex flex-wrap items-center gap-2">
          {deployment?.prefectDeploymentUrl && <a className={action} href={deployment.prefectDeploymentUrl} target="_blank" rel="noreferrer">
            Prefect deployment <LuExternalLink aria-hidden="true" />
          </a>}
          {deployment?.prefectRunUrl && <a className={action} href={deployment.prefectRunUrl} target="_blank" rel="noreferrer">
            Worker run <LuExternalLink aria-hidden="true" />
          </a>}
          {docsUrl && phase === "ready" && <a className={action + " border-cyan-200 bg-cyan-50 hover:bg-cyan-100"}
            href={docsUrl} target="_blank" rel="noreferrer"><LuBookOpen aria-hidden="true" /> API docs</a>}
          <button type="button" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gray-300 bg-slate-50 text-gray-600 hover:bg-gray-100"
            aria-label="Deployment logs" aria-expanded={props.openPanel} aria-controls="deployment-logs" onClick={props.onTogglePanel}>
            {props.openPanel ? <MdOutlineOpenInFull /> : <MdOutlineCloseFullscreen />}
          </button>
        </div>
      </div>
      <div className="border-t border-gray-200 px-4 py-3 text-sm sm:px-6">
        <p role="status" className={phase === "ready" ? "font-medium text-green-700" : "text-slate-600"}>{statusLabels[phase]}</p>
        {(props.error || (!props.openPanel && deployment?.error)) && <p role="alert" className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap break-words text-red-700">
          {props.error || deployment?.error}
        </p>}
      </div>
      <div id="deployment-logs" hidden={!props.openPanel} className="border-t border-slate-200 bg-slate-50">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
          <h2 className="text-sm font-semibold">Deployment logs</h2>
          <label className="flex min-w-40 flex-1 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-slate-500">
            <LuSearch aria-hidden="true" />
            <input className="w-full bg-transparent text-sm outline-none" aria-label="Filter deployment logs"
              placeholder="Filter and search logs" value={filter} onChange={event => setFilter(event.target.value)} />
          </label>
        </div>
        <div className="max-h-[32dvh] min-h-24 overflow-auto">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="sticky top-0 bg-slate-100 text-slate-600">
              <tr><th className="w-24 px-4 py-2">Time</th><th className="px-4 py-2">Event</th></tr>
            </thead>
            <tbody className="font-mono">
              {visible.map((event, index) => <tr key={event.timestamp + index} className="border-t border-slate-100 bg-white">
                <td className="whitespace-nowrap px-4 py-2 align-top text-slate-500">
                  {event.timestamp ? <time dateTime={event.timestamp}>{new Date(event.timestamp).toLocaleTimeString(undefined, { hour12: false })}</time> : "—"}
                </td>
                <td className="break-words px-4 py-2">
                  <span className={`mr-2 inline-block w-1.5 rounded-full align-middle ${event.level === "success" ? "bg-emerald-500" : "bg-sky-500"} h-1.5`} />
                  {event.message}
                </td>
              </tr>)}
              {!visible.length && <tr><td colSpan={2} className="px-4 py-3 text-slate-500">{filter ? "No matching events." : "Waiting for deployment events…"}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  </div>;
}
