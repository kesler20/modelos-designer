import ReactFlow, { Background, Controls, type Edge } from "reactflow";
import * as React from "react";
import { Link, useParams } from "react-router-dom";
import AutomationEngineCard from "./AutomationEngineCard";
import AutomationEngineDropDown from "./AutomationEngineDropdown";
import WorkflowInterface, { workflowError } from "../../models/WorkflowInterface";
import type { DeploymentStatus } from "../../../../shared/deployment";
import SuccessFullDeploymentModal from "../data_stream_designer/components/modals/SuccessFullDeploymentModal";

export enum AutomationEngineNodeState {
  IDLE = "idle",
  RUNNING = "running",
  SUCCESS = "success",
  FAILED = "failed",
}

const customNodeType = { automationEngineCard: AutomationEngineCard };
const steps = ["Register with Prefect", "Process worker pickup", "Health check"];
const edges: Edge[] = steps.slice(1).map((_, index) => ({
  id: "step-" + index, source: String(index), target: String(index + 1),
  sourceHandle: "sourceHandle", targetHandle: "targetHandle",
  type: "smoothstep", animated: true, style: { stroke: "black" },
}));

export default function AutomationEnginePage() {
  const { deploymentId } = useParams();
  const [deployment, setDeployment] = React.useState<DeploymentStatus>();
  const [error, setError] = React.useState("");
  const [openPanel, setOpenPanel] = React.useState(true);
  const [success, setSuccess] = React.useState<DeploymentStatus>();
  React.useEffect(() => {
    if (!deploymentId) return;
    const api = new WorkflowInterface();
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const result = await api.readDeployment(deploymentId);
        if (!active) return;
        setDeployment(result);
        setError("");
        if (result.phase === "ready") {
          const key = "modelos/deployment-celebrated/" + (result.prefectRunUrl ?? result.id);
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, "true");
            setSuccess(result);
          }
        }
      } catch (failure) {
        if (active) setError(workflowError(failure));
      }
      if (active) timer = window.setTimeout(poll, 1500);
    };
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [deploymentId]);

  const completed = deployment?.phase === "ready" ? 3 : deployment?.phase === "starting" ? 2
    : deployment?.phase === "waiting" || deployment?.prefectDeploymentUrl ? 1 : 0;
  const states = AutomationEngineNodeState;
  const nodes = steps.map((title, index) => ({
    id: String(index), type: "automationEngineCard", position: { x: index * 310, y: openPanel ? 0 : 150 },
    data: { title, state: index < completed ? states.SUCCESS : index > completed ? states.IDLE
      : deployment?.phase === "failed" || deployment?.phase === "crashed" ? states.FAILED
      : deployment?.phase === "stopped" ? states.IDLE : states.RUNNING },
  }));
  return <div className="relative h-dvh w-full">
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={customNodeType} nodesDraggable={false}
      nodesConnectable={false} zoomOnDoubleClick={false} fitView minZoom={0.2} style={{ background: "var(--secondary-color)" }}
      proOptions={{ hideAttribution: true }}>
      <Background /><Controls />
    </ReactFlow>
    <Link className="absolute left-6 top-5 rounded-full bg-white px-4 py-2 shadow-sm" to="/dsd">Workflow Designer</Link>
    <div className="absolute bottom-0 left-0 w-full">
      <AutomationEngineDropDown deployment={deployment} error={error} openPanel={openPanel}
        onTogglePanel={() => setOpenPanel(open => !open)} />
    </div>
    {success && success.id === deploymentId && <SuccessFullDeploymentModal deployment={success}
      onClose={() => setSuccess(undefined)} />}
  </div>;
}
