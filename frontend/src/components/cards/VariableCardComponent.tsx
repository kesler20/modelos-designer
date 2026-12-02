import { Paper } from "@mui/material";
import Knobs from "../knob/Knob";

// TODO: split the variable card component with a power off one and a central button one. and rename it to something better.
// Define whether you are using the custom central button or the power off button.
export default function VariableCardComponent(props: {
  name: React.ReactNode;
  min: number;
  max: number;
  value: number;
  stepSize: number;
  onValueChange: (value: number) => void;
  onStepSizeChange: (value: number) => void;
  onMinChange: (value: number) => void;
  onMaxChange: (value: number) => void;
  centralButtonClicked?: () => void;
  powerOff?: boolean;
  onPowerBtnClicked?: () => void;
  action?: React.ReactNode;
  surfaceClassName?: string;
}) {
  return (
    <Paper
      elevation={3}
      className={`
        flex flex-col justify-evenly items-center
        w-[250px] h-[300px]
        mt-[10px]
        glow
        ${props.surfaceClassName ?? "bg-white"}
        `}
    >
      {/* The card header */}
      <div className="flex items-center justify-between w-full">
        {/* Change the min value */}
        <div className="ml-2 mr-2 mt-1 border-0.1 workflow-field bg-gray-100 rounded-full border-gray-300 flex items-center justify-center w-[50px]">
          <input
            type="number"
            placeholder={`min=${props.min}`}
            className="bg-transparent text-black border-black w-full text-xs text-center"
            onChange={(e) => {
              if (e.target.value !== "") props.onMinChange(Number(e.target.value));
            }}
          />
        </div>

        {/* Sensor Name */}
        <p className="text-[#76889a] text-nowrap">{props.name}</p>

        {/* Change the maximum value */}
        <div className="ml-2 mr-2 mt-1 border-0.1 workflow-field bg-gray-100 rounded-full border-gray-300 flex items-center justify-center w-[50px]">
          <input
            type="number"
            placeholder={`max=${props.max}`}
            className="bg-transparent text-black border-black w-full text-center text-xs"
            onChange={(e) => {
              if (e.target.value !== "") props.onMaxChange(Number(e.target.value));
            }}
          />
        </div>
      </div>

      {/* The Knob */}
      <Paper
        className="workflow-dial-panel flex justify-center items-center w-[210px] h-[190px]"
        style={props.surfaceClassName ? undefined : { backgroundColor: "rgb(250, 250, 250)" }}
      >
        <Knobs
          value={props.value}
          stepSize={props.stepSize}
          onValueChange={(value: number) => {
            props.onValueChange(value);
          }}
          powerOff={props.powerOff}
          onPowerBtnClicked={props.onPowerBtnClicked}
          centralButtonClicked={props.centralButtonClicked}
          getCentralButton={props.action}
          min={props.min}
          max={props.max}
        />
      </Paper>

      {/* The Footer */}
      <div className="flex justify-around w-full items-center">
        {/* Change the step size of the variable */}
        <div className="ml-2 mr-2 border-0.1 workflow-field bg-gray-100 rounded-full border-gray-300 flex items-center justify-center w-[50px]">
          <input
            type="number"
            placeholder={`stp=${props.stepSize}`}
            className="bg-transparent text-black border-black w-full text-center text-xs"
            onChange={(e) => {
              if (e.target.value !== "") props.onStepSizeChange(Number(e.target.value));
            }}
          />
        </div>

        {/* Change the value of the variable */}
        <div className="ml-2 mr-2 border-0.1 workflow-field bg-gray-100 rounded-full border-gray-300 flex items-center justify-center w-[50px]">
          <input
            type="number"
            placeholder={`val=${props.value}`}
            className="bg-transparent text-black border-black w-full text-center text-xs"
            onChange={(e) => {
              if (e.target.value !== "") props.onValueChange(Number(e.target.value));
            }}
          />
        </div>
      </div>
    </Paper>
  );
}
