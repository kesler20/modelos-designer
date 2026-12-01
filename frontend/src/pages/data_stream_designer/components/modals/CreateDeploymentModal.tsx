import { IoIosArrowForward } from "react-icons/io";
import BasicModal from "../../../../components/modals/BasicModal";
import type { ReactFlowCanvas } from "@modelOS/schema";
import { FaMinus, FaPlus } from "react-icons/fa";
import { PiCloudArrowUpThin } from "react-icons/pi";
import type { DeploymentOptions, DeploymentStatus } from "../../../../../../shared/deployment";

export default function CreateDeploymentModal(props: {
  open: boolean;
  canvas: ReactFlowCanvas;
  draft: DeploymentOptions;
  workPools: string[];
  workPoolsError: string;
  previousDeployments: DeploymentStatus[];
  replacementId: string;
  onEventReplacement: (id: string) => void;
  busy: boolean;
  error: string;
  onEventChange: (draft: DeploymentOptions) => void;
  onEventSubmit: () => void;
  onEventClose: () => void;
}) {
  const { canvas, draft, busy } = props;
  const targets = new Set(canvas.edges.map(edge => edge.target));
  const inputCandidates = canvas.nodes.filter(node => node.data.node_type !== "Output" && !targets.has(node.id)
    && !Object.keys(node.data.input_schema ?? {}).length && Object.keys(node.data.output_schema ?? {}).length);
  const outputCandidates = canvas.nodes.filter(node => node.data.node_type === "Output" && targets.has(node.id));
  const interactive = draft.inputNodeIds.length > 0;
  const fieldClass = "mt-1 w-full rounded border border-gray-300 px-2 py-1";
  return <BasicModal open={props.open} handleClose={props.onEventClose} customModal={
    <div className="flex w-[400px] max-w-[95vw] max-h-[90vh] overflow-y-auto justify-center border-0.1 border-gray-200 bg-white rounded-2xl shadow-xl">
      <svg aria-hidden="true" className="w-[100px] h-[100px] absolute top-[-7px] left-[-15px] pointer-events-none">
        <circle cx="25" cy="25" r="5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="50" cy="25" r="10" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="75" cy="25" r="15" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="37.5" cy="50" r="7.5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="62.5" cy="50" r="12.5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="50" cy="75" r="10" fill="rgba(200, 200, 200,0.4)" />
      </svg>
      <form className="w-full px-8 pb-8 pt-16" onSubmit={event => {
        event.preventDefault();
        if (!busy && draft.outputNodeIds.length) props.onEventSubmit();
      }}>
        <fieldset disabled={busy} className="min-w-0 space-y-5">
          {props.previousDeployments.length > 0 && <label className="block text-gray-600">Deployment to replace
            <select className={fieldClass} value={props.replacementId} onChange={event => props.onEventReplacement(event.target.value)}>
              <option value="">Create a separate deployment</option>
              {props.previousDeployments.map(item => <option key={item.id} value={item.id}>
                {item.name} · {item.port ? "Port " + item.port : "Scheduled"}
              </option>)}
            </select>
          </label>}
          <label className="block text-gray-600">Deployment name
            <input className={fieldClass} required maxLength={100} value={draft.name}
              onChange={event => props.onEventChange({ ...draft, name: event.target.value })} />
          </label>
          <label className="block text-gray-600">Prefect work pool
            <select className={fieldClass} value={draft.workPool}
              onChange={event => props.onEventChange({ ...draft, workPool: event.target.value })}>
              {props.workPools.map(pool => <option key={pool} value={pool}>{pool}</option>)}
            </select>
          </label>
          {props.workPoolsError && <p role="status" className="text-sm text-gray-500">{props.workPoolsError}</p>}
          {(["inputNodeIds", "outputNodeIds"] as const).map(key => {
            const isInput = key === "inputNodeIds";
            const candidates = isInput ? inputCandidates : outputCandidates;
            return <div key={key} role="group" aria-label={isInput ? "Deployment inputs" : "Deployment outputs"}>
              <div className="flex items-center text-gray-500">
                <span className="mr-4 flex h-[38px] w-[38px] items-center justify-center rounded-full bg-gray-600 text-gray-200">
                  <IoIosArrowForward size={20} />
                </span>
                {isInput ? "Select input cards" : "Select output cards"}
              </div>
              <div className="mt-2 max-h-28 space-y-2 overflow-y-auto">
                {candidates.map(node => {
                  const selected = draft[key].includes(node.id);
                  return <button type="button" className="flex w-full items-center gap-4 text-left" key={node.id}
                    aria-pressed={selected} onClick={() => props.onEventChange({
                      ...draft, [key]: selected ? draft[key].filter(id => id !== node.id) : [...draft[key], node.id],
                    })}>
                    <span className={"flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white " +
                      (selected ? "bg-green-600 hover:bg-red-600" : "bg-gray-600 hover:bg-gray-400")}>
                      {selected ? <FaMinus /> : <FaPlus />}
                    </span>
                    {node.data.name}
                  </button>;
                })}
                {!candidates.length && <p className="text-sm text-gray-500">{isInput ? "No source cards available" : "Connect an Output card to deploy"}</p>}
              </div>
            </div>;
          })}
          {interactive ? <label className="block text-gray-600">HTTP port
            <input className={fieldClass} type="number" required min={1024} max={65535} value={draft.port || ""}
              onChange={event => props.onEventChange({ ...draft, port: Number(event.target.value) })} />
          </label> : <>
            <label className="block text-gray-600">Schedule interval in seconds
              <input className={fieldClass} type="number" required min={1} max={31536000} value={draft.intervalSeconds || ""}
                onChange={event => props.onEventChange({ ...draft, intervalSeconds: Number(event.target.value) })} />
            </label>
            <label className="block text-gray-600">Results file or folder inside .modelos
              <input className={fieldClass} placeholder="Use deployment results.json" value={draft.outputPath}
                onChange={event => props.onEventChange({ ...draft, outputPath: event.target.value })} />
            </label>
          </>}
          <button type="submit" disabled={!draft.outputNodeIds.length}
            className="btn mx-auto flex h-[56px] w-[200px] items-center justify-center rounded-full">
            {busy ? "Starting…" : props.replacementId ? "Re-deploy" : "Deploy Canvas"} <PiCloudArrowUpThin size={25} className="ml-4" />
          </button>
          {props.error && <p role="alert" className="text-sm text-red-700">{props.error}</p>}
        </fieldset>
      </form>
    </div>
  } />;
}
