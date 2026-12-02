import React, { memo } from "react";
import * as entities from "@modelOS/entities";
import { Handle, Position } from "reactflow";
import VariableCardComponent from "../../../../components/cards/VariableCardComponent";
import "../../../../components/knob/ChannelCommand.css";
import PortLabel from "./PortLabel";
import { inferShape } from "../../../../../../shared/canvas";
import { ShapeSchema } from "../../../../../../shared/dsl";
import { useReactFlowContext } from "../../../../contexts/ReactFlowContextProvider";

export default memo(({ data }: { data: entities.NodeConfig }) => {
  const { setCanvas } = useReactFlowContext();

  // TODO: make the configs as part of the data.
  const [variableConfigs, setVariableConfigs] = React.useState<{
    min: number;
    value: number;
    max: number;
    stepSize: number;
  }>(() => ({
    min: 0,
    value: 0,
    max: 100,
    stepSize: 1,
    ...data.configs,
  }));

  React.useEffect(() => {
    if (variableConfigs !== data.config) {
      setCanvas((prevCanvas) => {
        return {
          ...prevCanvas,
          nodes: prevCanvas.nodes.map((node) => {
            if (node.data.name === data.name) {
              return {
                ...node,
                data: {
                  ...node.data,
                  configs: variableConfigs,
                },
              };
            } else {
              return node;
            }
          }),
        };
      });
    }
  }, [variableConfigs]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
      event.stopPropagation();
    }
  };

  return (
    <div onKeyDown={handleKeyDown}>
      {/* Handle to the left of the variable card */}
      {Object.keys(data.output_schema ?? {}).map((param, index) => {
        return (
          <Handle
            key={index}
            type="source"
            position={Position.Right}
            id={param}
            title={data.display_names?.outputs?.[param] || param}
            style={{
              background: "#555",
              height: "10px",
              width: "10px",
            }}
          />
        );
      })}

      <VariableCardComponent
        surfaceClassName="workflow-card-surface workflow-variable-surface"
        {...variableConfigs}
        name={<PortLabel name={data.name} direction="output" shape={data.switched_on === false ? "null"
          : ShapeSchema.safeParse(Object.values(data.output_schema ?? {})[0]).success
            ? Object.values(data.output_schema ?? {})[0] : inferShape(variableConfigs.value)} />}
        powerOff={!data.switched_on}
        onPowerBtnClicked={() => setCanvas(previous => ({
          ...previous,
          nodes: previous.nodes.map(node => node.data.name !== data.name ? node : {
            ...node, data: { ...node.data, switched_on: !node.data.switched_on },
          }),
        }))}
        onValueChange={value => setVariableConfigs(previous => ({ ...previous, value }))}
        onStepSizeChange={stepSize => setVariableConfigs(previous => ({ ...previous, stepSize }))}
        onMinChange={min => setVariableConfigs(previous => ({ ...previous, min }))}
        onMaxChange={max => setVariableConfigs(previous => ({ ...previous, max }))}
      />
    </div>
  );
});
