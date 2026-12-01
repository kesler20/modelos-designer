import { IoIosArrowForward } from "react-icons/io";
import { FaArrowUpRightFromSquare } from "react-icons/fa6";
import { MdOutlineDeleteForever } from "react-icons/md";
import BasicModal from "../../../../components/modals/BasicModal";
import { ReactFlowNode } from "@modelOS/schema";
import type { NodeConfig } from "@modelOS/entities";
import { datasetOutputColumns } from "../../datasetPorts";
import { formatPortType } from "../cards/PortLabel";

// ============================================================ //
//                                                              //
//   EDIT CARD MODAL                                            //
//                                                              //
//   Edits instance and parameter display labels. The workflow   //
//   page owns the draft and saves UI metadata without rewiring. //
//                                                              //
// ============================================================ //

export default function EditCardModal(props: {
  tableColumnThreshold: number;
  onEventDatasetColumnToggle: (column: string, enabled: boolean) => void;
  open: boolean;
  onEditButtonClicked: (modifiedCard: ReactFlowNode) => void;
  onDeleteButtonClicked: (cardToDelete: ReactFlowNode) => void;
  cardSelectedToBeEdited: ReactFlowNode;
  onEventDraftChange: (card: ReactFlowNode) => void;
  variableTexts: Record<string, string>;
  variableErrors: Record<string, string>;
  onEventVariableValues: (port: string, text: string) => void;
  onEventVariableAdd: () => void;
  onEventVariableRemove: (port: string) => void;
  onClose: () => void;
}) {
  const card = props.cardSelectedToBeEdited;
  const data = card?.data as NodeConfig | undefined;
  const handleEventLabelChange = (direction: "inputs" | "config" | "outputs", port: string, label: string) => {
    props.onEventDraftChange({ ...card, data: { ...data, display_names: { ...data?.display_names,
      [direction]: { ...data?.display_names?.[direction], [port]: label } } } });
  };
  return <BasicModal palette="original" open={props.open} handleClose={props.onClose} customModal={data && (
    <div className="relative flex items-center justify-center w-[560px] max-w-[95vw] max-h-[90vh] overflow-y-auto border-0.1 border-gray-200 bg-white rounded-2xl shadow-xl">
      <svg className="w-[100px] h-[100px] absolute top-[-7px] left-[-15px]" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="25" cy="25" r="5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="50" cy="25" r="10" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="75" cy="25" r="15" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="37.5" cy="50" r="7.5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="62.5" cy="50" r="12.5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="50" cy="75" r="10" fill="rgba(200, 200, 200,0.4)" />
      </svg>
      <form className="flex items-center flex-col w-full px-6 pt-14" onSubmit={event => { event.preventDefault(); props.onEditButtonClicked(card); }}>
        <div className="flex w-full items-center text-gray-500 mb-6">
          <div className="flex justify-center items-center w-[38px] h-[38px] bg-gray-600 rounded-full text-gray-200 ml-2 mr-6"><IoIosArrowForward size={20} /></div>
          <h2>Edit {data.node_type}</h2>
        </div>
        <label className="w-full text-sm text-gray-500 mb-4">Card name
          <input required aria-label="Card name" className="block w-full mt-2 px-2 py-2 border border-gray-300 rounded-md text-black" value={data.name}
            onChange={event => props.onEventDraftChange({ ...card, data: { ...data, name: event.target.value } })} />
        </label>
        {data.node_type === "Variables" && <label className="w-full flex items-center gap-2 text-sm text-gray-500 mb-4">
          <input type="checkbox" checked={data.switched_on === false} onChange={event => props.onEventDraftChange({ ...card, data: { ...data, switched_on: !event.target.checked } })} />
          Pause before this input
        </label>}
        {data.dataset_columns && <fieldset className="w-full mb-4 border border-gray-200 rounded-xl p-3">
          <legend className="text-sm text-gray-500">Dataset schema</legend>
          <p aria-label="Dataset shape" className="text-sm text-gray-500 mb-3">{data.dataset_rows ?? 0} rows × {Object.keys(data.dataset_columns).length} columns</p>
          <div className="dataset-column-scroll max-h-[240px] overflow-y-auto overscroll-contain" tabIndex={0} aria-label="Dataset columns">
            {(data.dataset_column_order ?? Object.keys(data.dataset_columns)).map(column => <div key={column} className="mb-3">
              <label className="flex items-center gap-2 text-sm text-gray-500">
                <input type="checkbox" aria-label={`Expose dataset column ${column}`} checked={datasetOutputColumns(data, props.tableColumnThreshold).includes(column)}
                  onChange={event => props.onEventDatasetColumnToggle(column, event.target.checked)} />
                <span className="min-w-0 break-all">{column}</span><span className="ml-auto text-xs whitespace-nowrap">{formatPortType(Array.isArray(data.dataset_columns![column]) ? data.dataset_columns![column][0] : data.dataset_columns![column])}</span>
              </label>
              <input aria-label={`outputs ${column} display name`} className="w-full mt-1 px-2 py-2 border border-gray-300 rounded-md text-black text-sm" placeholder={column}
                value={data.display_names?.outputs?.[column] ?? ""} onChange={event => handleEventLabelChange("outputs", column, event.target.value)} />
            </div>)}
          </div>
        </fieldset>}
        {(["inputs", "config", "outputs"] as const).map(direction => {
          const schema = direction === "inputs" ? data.input_schema : direction === "outputs" ? data.output_schema : data.config_schema ?? data.config;
          const ports = Object.keys(schema ?? {}).filter(port => direction !== "outputs" || !data.dataset_columns || port === data.dataset_matrix_port);
          return ports.length > 0 && <fieldset key={direction} className="w-full mb-4 border border-gray-200 rounded-xl p-3">
            <legend className="text-sm text-gray-500">{direction === "inputs" ? "Inputs" : direction === "outputs" ? "Outputs" : "Configuration"}</legend>
            {ports.map(port => {
              const label = (direction !== "config" ? data.package_labels?.[direction][port] : undefined) ?? port;
              return <div key={port}>
              <label className="grid grid-cols-2 items-center gap-3 mb-2 text-sm text-gray-500">
              <span>{label}</span>
              <input aria-label={`${direction} ${label} display name`} className="w-full px-2 py-2 border border-gray-300 rounded-md text-black" placeholder={label}
                value={data.display_names?.[direction]?.[port] ?? ""} onChange={event => handleEventLabelChange(direction, port, event.target.value)} />
              </label>
              {data.node_type === "Variables" && direction === "outputs" && <div className="mb-4">
                <label className="text-xs text-gray-500">Values<textarea aria-label={`${port} values`} aria-invalid={!!props.variableErrors[port]} className="w-full border border-gray-300 rounded-md p-2 text-black text-sm" rows={3}
                  value={props.variableTexts[port] ?? JSON.stringify(data.values?.[port] ?? [])} onChange={event => props.onEventVariableValues(port, event.target.value)} /></label>
                {props.variableErrors[port] && <p role="alert" className="text-xs text-red-600">{props.variableErrors[port]}</p>}
                <button type="button" disabled={ports.length <= 1} className="text-xs text-red-500 disabled:opacity-40" onClick={() => props.onEventVariableRemove(port)}>Remove variable</button>
              </div>}
            </div>})}
            {data.node_type === "Variables" && direction === "outputs" && <button type="button" className="text-sm text-gray-500 border border-gray-300 rounded-md px-3 py-1" onClick={props.onEventVariableAdd}>+ Add variable</button>}
          </fieldset>;
        })}
        <button type="submit" disabled={!data.name.trim() || (data.node_type === "Variables" && Object.values(props.variableErrors).some(Boolean))} className="modal__card__btn--create mt-6 w-[180px] h-[50px] mb-8"><p className="mr-2">Edit Card</p><FaArrowUpRightFromSquare size={13} /></button>
        <button type="button" className="modal__card__btn--delete w-[180px] h-[50px] mb-8" onClick={() => props.onDeleteButtonClicked(card)}><p className="mr-2">Delete Card</p><MdOutlineDeleteForever size={23} /></button>
      </form>
    </div>
  )} />;
}
