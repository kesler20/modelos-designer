import { IoIosArrowForward } from "react-icons/io";
import BasicModal from "../../../../components/modals/BasicModal";
import { ReactFlowCanvas } from "@modelOS/schema";
import { FaArrowUpRightFromSquare } from "react-icons/fa6";
import { FaMinus, FaPlus } from "react-icons/fa";
import { formatPortType, getPortShape } from "../cards/PortLabel";

// ============================================================ //
//                                                              //
//   CREATE PACKAGE MODAL                                       //
//                                                              //
//   Keeps the modelOS packaging form and selection controls.    //
//   The workflow page owns the draft and publishes the package. //
//                                                              //
// ============================================================ //

type Selection = { name: string; description: string; inputNodeIds: string[]; outputNodeIds: string[] };
type PackageForm = {
  canvas: ReactFlowCanvas;
  draft: Selection;
  onEventDraftChange: (draft: Selection) => void;
  onSubmit: () => void;
  editing: boolean;
  legacyOutputs: boolean;
  busy: boolean;
  error: string;
};

function CreatePackageComponent(props: PackageForm) {
  const candidates = props.canvas.nodes.filter(node => node.data.node_type !== "Output" && Object.keys(node.data.output_schema ?? {}).length > 0);
  const connectedInputs = new Set(props.canvas.edges.map(edge => edge.target));
  const inputCandidates = candidates.filter(node =>
    !connectedInputs.has(node.id) && Object.keys(node.data.input_schema ?? {}).length === 0,
  );
  const outputCards = props.canvas.nodes.filter(node => node.data.node_type === "Output");
  const outputCandidates = props.legacyOutputs && !outputCards.length ? candidates : outputCards;
  const toggle = (key: "inputNodeIds" | "outputNodeIds", id: string) => {
    const selection = props.draft[key];
    props.onEventDraftChange({ ...props.draft, [key]: selection.includes(id) ? selection.filter(value => value !== id) : [...selection, id] });
  };
  return (
    <div
      className={`
    flex justify-center
    w-[400px] h-[600px] max-w-[95vw] max-h-[90vh] overflow-y-auto
    border-0.1 border-gray-200
    bg-white
    rounded-2xl shadow-xl`}
    >
      <svg
        className="w-[100px] h-[100px] absolute top-[-7px] left-[-15px]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle cx="25" cy="25" r="5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="50" cy="25" r="10" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="75" cy="25" r="15" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="37.5" cy="50" r="7.5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="62.5" cy="50" r="12.5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="50" cy="75" r="10" fill="rgba(200, 200, 200,0.4)" />
      </svg>

      <form className="flex items-center flex-col w-fit max-w-full px-6" onSubmit={event => { event.preventDefault(); if (!props.busy && props.draft.outputNodeIds.length) props.onSubmit(); }}>
        {/* Change the name of the canvas */}

        <div className="mt-14">
          <div className="flex w-full justify-start items-center text-gray-500">
            <div
              className={`
              flex justify-center items-center
              w-[38px] h-[38px]
              bg-gray-600
              rounded-full text-gray-200
              ml-2 mr-6
            `}
            >
              <IoIosArrowForward size={20} />
            </div>
            <p>Edit Package (Sub-system) Name ?</p>
          </div>
          <input
            className={`
            text-center
            bg-transparent
            text-black
            w-full
            ml-2`}
            style={{
              border: "none",
              outline: "none",
              borderBottom: "1px solid rgb(193, 197, 204)",
            }}
            aria-label="Package name"
            type="text"
            value={props.draft.name}
            disabled={props.busy}
            required
            onChange={event => props.onEventDraftChange({ ...props.draft, name: event.target.value })}
          />
        </div>

        <label className="mt-5 w-full text-sm text-gray-600">Package description
          <textarea rows={2} maxLength={12000} disabled={props.busy} value={props.draft.description}
            className="mt-1 w-full resize-y rounded border border-gray-300 p-2 text-gray-800"
            onChange={event => props.onEventDraftChange({ ...props.draft, description: event.target.value })} />
        </label>
        {(["inputNodeIds", "outputNodeIds"] as const).map(key => (
          <div key={key} role="group" aria-label={key === "inputNodeIds" ? "Package inputs" : "Package outputs"} className="mt-8 flex w-full min-w-0 shrink-0 flex-col items-center mb-2">
            <div className="flex w-full justify-start items-center text-gray-500">
              <span className="flex justify-center items-center w-[38px] h-[38px] shrink-0 bg-gray-600 rounded-full text-gray-200 ml-2 mr-6">
                <IoIosArrowForward size={20} />
              </span>
              <p>{key === "inputNodeIds" ? "Select Package Inputs ?" : "Select Package Outputs ?"}</p>
            </div>
            <div className="mt-2 flex w-full max-h-[84px] flex-col gap-2 overflow-y-auto">
              {(key === "inputNodeIds" ? inputCandidates : outputCandidates).map(node => {
                const selected = props.draft[key].includes(node.id);
                const isOutputCard = node.data.node_type === "Output";
                const incoming = isOutputCard ? props.canvas.edges.filter(edge => edge.target === node.id) : [];
                const portDescriptions = isOutputCard
                  ? incoming.map(edge => {
                      const producer = candidates.find(candidate => candidate.id === edge.source);
                      return producer && edge.sourceHandle
                        ? `${producer.data.name} (${formatPortType(getPortShape(producer.data, edge.sourceHandle, "outputs"))})`
                        : "Any";
                    })
                  : Object.keys(node.data.output_schema ?? {}).map(port => {
                      const label = node.data.display_names?.outputs?.[port] || node.data.package_labels?.outputs?.[port] || port;
                      return `${label} (${formatPortType(getPortShape(node.data, port, "outputs"))})`;
                    });
                return <button type="button" key={node.id} aria-pressed={selected} disabled={props.busy || (isOutputCard && !incoming.length && !selected)}
                  aria-label={`${key === "inputNodeIds" ? "Input" : "Output"}: ${node.data.name}`}
                  className="flex w-full min-h-[38px] shrink-0 items-center text-left"
                  onClick={() => toggle(key, node.id)}>
                  <span className={`flex w-[38px] h-[38px] shrink-0 items-center justify-center rounded-full text-gray-200 ml-2 mr-6 ${selected ? "bg-green-600 hover:bg-red-600" : "bg-gray-600 hover:bg-gray-400"}`}>
                    {selected ? <FaMinus size={15} /> : <FaPlus size={15} />}
                  </span>
                  <span className="min-w-0 break-words">
                    <span className="block">{node.data.name}</span>
                    <span className="block text-xs text-gray-500">
                      {portDescriptions.join(", ") || "Connect an output to this card"}
                    </span>
                  </span>
                </button>;
              })}
              {key === "outputNodeIds" && !outputCandidates.length && <p className="text-sm text-gray-500">Add and connect an Output card to expose a package output.</p>}
            </div>
          </div>
        ))}
        {props.error && <p role="alert" className="mt-4 text-sm text-red-600">{props.error}</p>}
        <button type="submit" disabled={props.busy || !props.draft.name.trim() || !props.draft.outputNodeIds.length}
          className="modal__card__btn--create mt-12 w-[180px] h-[50px] shrink-0 mb-8 disabled:opacity-50">
          <p className="mr-2">{props.busy ? "Saving..." : props.editing ? "Save package" : "Package System"}</p>
          <FaArrowUpRightFromSquare size={13} />
        </button>
      </form>
    </div>
  );
}

export default function CreatePackageModal(props: Omit<PackageForm, "canvas"> & {
  open: boolean;
  currentCanvas: ReactFlowCanvas;
  onClose: () => void;
}) {
  return (
    <BasicModal open={props.open} palette="original"
      customModal={<CreatePackageComponent {...props} canvas={props.currentCanvas} />}
      handleClose={() => { if (!props.busy) props.onClose(); }}
    />
  );
}
