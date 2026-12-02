import * as React from "react";
import { Handle, Position, useUpdateNodeInternals } from "reactflow";
import type { NodeConfig } from "@modelOS/entities";
import VariablesCardComponent from "../../../../components/cards/VariablesCardComponent";
import PortLabel, { formatPortType } from "./PortLabel";

import { VariablesCardEvents } from "./VariablesCardEvents";

// ============================================================ //
//                                                              //
//   VARIABLES CARD                                             //
//                                                              //
//   Renders named list handles and the original tabbed editor.  //
//   Page-owned events update independent canvas instances.      //
//                                                              //
// ============================================================ //
export default function VariablesCard(props: { id: string; data: NodeConfig }) {
  const events = React.useContext(VariablesCardEvents);
  const updateInternals = useUpdateNodeInternals();
  const ports = Object.keys(props.data.output_schema ?? {});
  const activePort = events?.editors[props.id]?.active;
  const activeError = events?.editors[props.id]?.errors?.[activePort ?? ports[0]];
  React.useLayoutEffect(() => { updateInternals(props.id); }, [props.id, ports.join("\0"), activePort, activeError, updateInternals]);
  if (!events) throw new Error("Variables cards require workflow page events");
  const editor = events.editors[props.id];
  const active = editor?.active && ports.includes(editor.active) ? editor.active : ports[0];
  return <VariablesCardComponent
    surfaceClassName="workflow-card-surface workflow-variable-surface"
    header={<>
      <p className="w-full text-center text-[#76889a] truncate">{props.data.name}</p>
      {ports.map((port, index) => <Handle key={port} type="source" id={port} position={Position.Right}
        title={`${props.data.display_names?.outputs?.[port] || port} (${formatPortType(props.data.output_schema?.[port])})`}
        style={{ top: `${(index + 1) * 100 / (ports.length + 1)}%`, width: 10, height: 10, background: "#555" }} />)}
    </>}
    variables={ports.map(port => ({ port, name: props.data.display_names?.outputs?.[port] || port, values: props.data.values?.[port] ?? [],
      label: <span className="inline-flex items-center gap-1"><PortLabel name={props.data.display_names?.outputs?.[port] || port} shape={props.data.output_schema?.[port]} direction="output" /><span className="text-xs text-gray-400" title="Number of rows">({props.data.values?.[port]?.length ?? 0})</span></span>, error: editor?.errors?.[port],
      min: props.data.configs?.bounds?.[port]?.min ?? 0, max: props.data.configs?.bounds?.[port]?.max ?? 100 }))}
    previewCount={events.previewCount}
    activePort={active}
    onEventSelect={port => events.onEventSelect(props.id, port)}
    onEventFill={(port, value) => events.onEventFill(props.id, port, value)} onEventLengthChange={(port, length) => events.onEventLengthChange(props.id, port, length)}
    onEventBoundsChange={(port, bound, value) => events.onEventBoundsChange(props.id, port, bound, value)} />;
}
