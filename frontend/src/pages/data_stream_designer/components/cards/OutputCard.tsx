import { memo } from "react";
import * as entities from "@modelOS/entities";
import { Handle, Position } from "reactflow";
import { useReactFlowContext } from "../../../../contexts/ReactFlowContextProvider";
import PortLabel, { getPortShape } from "./PortLabel";

export default memo(({ id, data }: { id: string; data: entities.NodeConfig }) => {
  const { canvas } = useReactFlowContext();
  const incoming = canvas.edges.filter(edge => edge.target === id);
  const fields = incoming.map(edge => {
    const source = canvas.nodes.find(node => node.id === edge.source);
    const port = edge.sourceHandle ?? "";
    const label = source?.data.display_names?.outputs?.[port] || source?.data.package_labels?.outputs?.[port]
      || (port.startsWith("port-") ? "Output" : port);
    return [`${source?.data.name ?? "Source"}.${label}`, source ? getPortShape(source.data, port, "outputs") : undefined] as const;
  });
  const shape = fields.length === 1 ? fields[0][1] : fields.length > 1 ? Object.fromEntries(fields.map(([name, type]) => [name, type ?? "json"])) : undefined;
  const centralCrossColor = "rgb(110,110,110,)";
  return (
    <div
      className={`
      w-[60px] h-[60px] 
      workflow-card-surface
      rounded-full shadow-xl border-gray-400 border-0.1
      flex items-center justify-center
      `}
    >
      {
        <Handle
          type="target"
          position={Position.Left}
          id={Object.keys(data.input_schema ?? {})[0]}
          title={data.name}
          style={{
            background: centralCrossColor,
            marginLeft: "31%",
            width: "30px",
            height: "30px",
          }}
        />
      }
      <p className="absolute top-[65px]"><PortLabel name={data.name} shape={shape} direction="input" /></p>
    </div>
  );
});
