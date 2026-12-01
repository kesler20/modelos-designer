import * as React from "react";
import { createPortal } from "react-dom";
import { XIcon } from "lucide-react";
import Confetti from "react-confetti";
import BasicModal from "../../../../components/modals/BasicModal";
import type { DeploymentStatus } from "../../../../../../shared/deployment";

function DeploymentSuccessContent({ deployment, onClose }: {
  deployment: DeploymentStatus;
  onClose: () => void;
}) {
  const [runConfetti, setRunConfetti] = React.useState(false);

  React.useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setRunConfetti(true);
    const timer = window.setTimeout(() => setRunConfetti(false), 6000);
    return () => window.clearTimeout(timer);
  }, []);

  return <>
    {runConfetti && createPortal(<Confetti aria-hidden="true" recycle={false}
      numberOfPieces={420} tweenDuration={900} gravity={0.19} initialVelocityY={18}
      colors={["#06b6d4", "#38bdf8", "#2563eb", "#818cf8", "#fbbf24", "#fb7185", "#34d399"]}
      style={{ position: "fixed", inset: 0, zIndex: 1301, pointerEvents: "none" }} />, document.body)}
    <div className="relative w-[min(36rem,calc(100vw-2rem))] rounded-lg bg-white p-6 shadow-xl">
      <div className="mb-4 flex items-start justify-between gap-4">
        <h2 id="modal-modal-title" className="text-2xl font-bold text-gray-800">Deployment successful 🚀</h2>
        <button type="button" className="text-gray-500 hover:text-gray-700" aria-label="Close" onClick={onClose}>
          <XIcon size={24} />
        </button>
      </div>
      <p id="modal-modal-description" className="mb-4 text-gray-600">
        {deployment.name} is {deployment.mode === "http" ? "ready to accept requests." : "ready to run on its Prefect schedule."}
      </p>
      {deployment.mode === "scheduled" && deployment.outputPath && <p className="mb-4 break-all text-sm text-gray-600">
        Results are saved to {deployment.outputPath}
      </p>}
      <div className="flex flex-wrap gap-4">
        {deployment.mode === "http" && deployment.port && <a className="text-blue-600 hover:underline"
          href={"http://127.0.0.1:" + deployment.port + "/docs"} target="_blank" rel="noreferrer">Open API docs</a>}
        {deployment.prefectDeploymentUrl && <a className="text-blue-600 hover:underline"
          href={deployment.prefectDeploymentUrl} target="_blank" rel="noreferrer">View in Prefect</a>}
      </div>
    </div>
  </>;
}

export default function SuccessFullDeploymentModal(props: {
  deployment: DeploymentStatus;
  onClose: () => void;
}) {
  return <BasicModal open palette="original" handleClose={props.onClose}
    customModal={<DeploymentSuccessContent {...props} />} />;
}
