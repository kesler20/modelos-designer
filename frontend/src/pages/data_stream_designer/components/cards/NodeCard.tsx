import React, { memo } from "react";
import { CardDetail } from "@modelOS/types";
import * as entities from "@modelOS/entities";
import { Handle, Position, useUpdateNodeInternals } from "reactflow";
import { Divider } from "@mui/material";
import { FaDatabase, FaExternalLinkAlt } from "react-icons/fa";
import { AiOutlinePoweroff } from "react-icons/ai";
import { TbMathFunction } from "react-icons/tb";
import { GrConnect } from "react-icons/gr";
import { NodeCardEvents } from "./NodeCardEvents";
import { getLibraryGroup } from "../../namespaceTree";
import { GoPackage } from "react-icons/go";
import { LuCode, LuInfo, LuTable2, LuWrench } from "react-icons/lu";
import PortLabel, { cardPortLabel, getPortShape } from "./PortLabel";
import { visibleOutputPorts } from "../../datasetPorts";
// ============================================================ //
//                                                              //
//   NODE CARD                                                  //
//                                                              //
//   Renders transformation ports and retained card controls.    //
//   Canvas state comes from the workflow page and its context.  //
//                                                              //
// ============================================================ //
export default memo(({ id, data }: { id: string; data: entities.NodeConfig }) => {
  const events = React.useContext(NodeCardEvents);
  if (!events) throw new Error("Node cards require workflow page events");
  const outputs = visibleOutputPorts(data, events.tableColumnThreshold, events.connectedOutputs[id]);
  const updateInternals = useUpdateNodeInternals();
  const inputPorts = Object.keys(data.input_schema ?? {}).join("\0");
  const outputPorts = outputs.join("\0");
  const group = getLibraryGroup(data);
  const connector = group === "connectors";
  const sourceLabel = group === "packages" ? "Open package canvas"
    : group === "data-sets" ? "Edit data table" : "Edit Python source";
  const runLabel = group === "packages" ? "Open package flow in Prefect" : "Open node task run in Prefect";
  const changed = events.sourceStatus[data.definition_id ?? data.id]?.changed;
  const showSourceLight = (group === "transformation-nodes" || group === "utilities") && /\.py(?::|$)/i.test(data.src ?? "");
  const cardRef = React.useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = React.useState(0);
  React.useLayoutEffect(() => { updateInternals(id); }, [id, inputPorts, outputPorts, cardHeight, updateInternals]);
  const handleHeight =
    cardHeight /
    (Math.max(
      Object.keys(data.input_schema ?? {}).length,
      outputs.length,
    ) +
      5);

  const srcValue = data.src ?? "";
  const extension = srcValue
    .split(":")[0]
    .split(".")
    .slice(-1)[0]
    .toLowerCase();

  // ========================= //
  //                           //
  //   COMPONENT SIDE EFFECTS  //
  //                           //
  // ========================= //

  React.useLayoutEffect(() => {
    if (cardRef.current) {
      setCardHeight(cardRef.current.offsetHeight);
    }
  }, [data, outputPorts]);

  // ========================= //
  //                           //
  //   CUSTOM RENDER METHODS   //
  //                           //
  // ========================= //

  const renderSystemIcon = () => {
    if (group === "packages") return <GoPackage size={20} />;
    if (group === "utilities") return <LuWrench size={20} />;
    if (connector) return <GrConnect size={20} />;
    if (group === "data-sets") return <FaDatabase size={20} />;
    return <TbMathFunction size={20} />;
  };

  // =================== //
  //                     //
  //   RENDER FUNCTION   //
  //                     //
  // =================== //

  return (
    <div ref={cardRef}>
      {showSourceLight && <span role="status" aria-label={changed ? "Unreviewed source changes" : "Source reviewed"}
        title={changed ? "Open the source editor to review the changes." : "No unreviewed source changes."}
        className={`node-source-light${changed ? " node-source-changed" : ""}`} />}
      {Object.keys(data.input_schema ?? {}).map((param, index) => {
        const handleTop = `${handleHeight * (index + 3)}px`;
        return (
          <div key={index}>
            <Handle
              type="target"
              position={Position.Left}
              id={param}
              style={{
                background: "#555",
                top: handleTop,
                width: "10px",
                height: "10px",
              }}
            />
            <p
              className="absolute left-[15px] -translate-y-1/2"
              style={{ top: handleTop }}
            >
              <PortLabel name={cardPortLabel(data, param, "inputs")} shape={getPortShape(data, param, "inputs")} direction="input" />
            </p>
          </div>
        );
      })}
      {outputs.map((param, index) => {
        const handleTop = `${handleHeight * (index + 3)}px`;
        return (
          <React.Fragment key={param}>
            <Handle
              type="source"
              position={Position.Right}
              id={param}
              style={{
                background: "#555",
                height: "10px",
                width: "10px",
                top: handleTop,
              }}
            />
            <p
              className="absolute right-[15px] -translate-y-1/2"
              style={{ top: handleTop }}
            >
              <PortLabel name={cardPortLabel(data, param, "outputs")} shape={getPortShape(data, param, "outputs")} direction="output" />
            </p>
          </React.Fragment>
        );
      })}
      <div className="workflow-card-surface min-w-[340px] shadow-xl rounded-xl pl-4 pr-4 pb-4 border-0.1 border-gray-300">
        <div className="flex justify-end pt-2">
          {data.node_type !== CardDetail.Package ? (
            <p>{`(${extension})`}</p>
          ) : (
            <p>v1</p> // for package we show a version.
          )}
        </div>
        <p>{data.name}</p>
        <Divider />
        {Object.keys(data.input_schema ?? {}).length >=
        outputs.length
          ? Object.keys(data.input_schema ?? {}).map((_, index) => {
              return <div key={index} className="h-12"></div>;
            })
          : outputs.map((_, index) => {
              return <div key={index} className="h-12"></div>;
            })}
        <div className="grid grid-cols-5 place-items-center pt-12 nodrag" onDoubleClick={event => event.stopPropagation()}>
            <button type="button" aria-label={sourceLabel} title={sourceLabel}
              className="w-10 h-10 flex items-center justify-center text-gray-500 hover:bg-[#d7eaf6] hover:text-[#285974] rounded-full" onClick={() => events.onEventOpen(id, data)}>
              {group === "data-sets" ? <LuTable2 size={17} /> : <LuCode size={18} />}
            </button>
            <button type="button" aria-label={runLabel} title={runLabel}
              className="w-10 h-10 flex items-center justify-center text-gray-500 hover:bg-[#d7eaf6] hover:text-[#285974] rounded-full" onClick={() => events.onEventOpenRun(id, data)}>
              <FaExternalLinkAlt size={14} />
            </button>
          <button type="button" aria-label={data.switched_on === false ? "Release node breakpoint" : "Pause before node"} title={data.switched_on === false ? "Release node breakpoint" : "Pause before node"}
            onClick={() => events.onEventToggle(id)} className={data.switched_on !== false
              ? "w-10 h-10 rounded-full flex justify-center items-center text-red-400 bg-gradient-radial cursor-pointer hover:shadow-md"
              : "w-10 h-10 rounded-full flex justify-center items-center text-gray-500 bg-gradient-radial-off cursor-pointer hover:shadow-md"}>
            <AiOutlinePoweroff />
          </button>
            <button type="button" aria-label="Show node documentation" title="Show node documentation"
              className="w-10 h-10 flex items-center justify-center text-gray-500 hover:bg-[#d7eaf6] hover:text-[#285974] rounded-full" onClick={() => events.onEventDocumentation(data)}><LuInfo size={17} /></button>
            <span className="w-10 h-10 flex items-center justify-center text-gray-600" title={group === "packages" ? "Package" : connector ? "Connector" : group === "data-sets" ? "Data set" : group === "utilities" ? "Utility" : "Transformation"}>{renderSystemIcon()}</span>
        </div>
      </div>
    </div>
  );
});
