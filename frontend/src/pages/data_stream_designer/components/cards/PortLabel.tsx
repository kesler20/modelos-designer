import { ExecutionSchema, ShapeSchema, type Shape } from "../../../../../../shared/dsl";
import { inferShape } from "../../../../../../shared/canvas";
import type { NodeConfig } from "@modelOS/entities";

export function cardPortLabel(data: NodeConfig, port: string, direction: "inputs" | "outputs"): string {
  return data.display_names?.[direction]?.[port] || data.package_labels?.[direction]?.[port]
    || (/^port-[0-9a-f]{64}$/i.test(port) ? direction === "inputs" ? "Input" : "Output" : port);
}

export function getPortShape(data: NodeConfig, port: string, direction: "inputs" | "outputs"): Shape | undefined {
  if (data.node_type === "Variable" && direction === "outputs" && data.switched_on === false) return "null";
  const parsed = ShapeSchema.safeParse(data[direction === "inputs" ? "input_schema" : "output_schema"]?.[port]);
  if (!parsed.success) return data.node_type === "Variable" && direction === "outputs" ? inferShape(data.configs?.value ?? data.config?.value ?? 0) : undefined;
  let shape = parsed.data;
  const execution = ExecutionSchema.safeParse(data.execution);
  if (!execution.success) return shape;
  const adapter = execution.data[direction][port] ?? "identity";
  if (adapter !== "identity") {
    const remove = direction === "inputs" ? adapter === "wrap" : adapter === "unwrap";
    shape = remove ? Array.isArray(shape) ? shape[0] : shape : [shape];
  }
  if (execution.data.mode === "map" && (direction === "outputs" || execution.data.over.includes(port))) shape = [shape];
  return shape;
}

export function formatPortType(shape: unknown): string {
  const parsed = ShapeSchema.safeParse(shape);
  if (!parsed.success) return "Any";
  const format = (item: Shape): string => Array.isArray(item) ? `list[${format(item[0])}]`
    : typeof item === "object" ? "dict" : ({ integer: "int", number: "float", string: "str", boolean: "bool", null: "None", json: "Any" })[item];
  return format(parsed.data);
}

// ============================================================ //
//                                                              //
//   PORT LABEL                                                 //
//                                                              //
//   Shows a display name and its schema type beside a handle.  //
//   Cards supply presentation data without changing port IDs.  //
//                                                              //
// ============================================================ //
export default function PortLabel(props: { name: string; shape: unknown; direction: "input" | "output" }) {
  const detail = JSON.stringify(props.shape);
  const title = detail && !/reactflow__edge-|port-[a-f0-9]{64}/i.test(detail) ? detail : undefined;
  const type = <span className="text-xs text-gray-400" title={title}>({formatPortType(props.shape)})</span>;
  return <span className="inline-flex items-center gap-1 whitespace-nowrap">
    {props.direction === "output" && type}<span>{props.name}</span>{props.direction === "input" && type}
  </span>;
}
