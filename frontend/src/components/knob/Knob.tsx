import { Knob, Pointer, Arc } from "rc-knob";
import "./knob.css";
import { AiOutlinePoweroff } from "react-icons/ai";
import { PiCloudArrowDownThin } from "react-icons/pi";

// Define whether you are using the custom central button or the power off button.
export default function Knobs(props: {
  min: number;
  max: number;
  value: number;
  powerOff?: boolean;
  onValueChange?: any;
  onPowerBtnClicked?: any;
  centralButtonClicked?: any;
  stepSize?: number;
  getCentralButton?: React.ReactNode;
}) {
  function formatNumber(value: number) {
    if (value < 0.01) {
      return value.toExponential(1);
    } else {
      return value;
    }
  }

  return (
    <div className="knob__outer">
      <div className="knob__inner">
        <div className="circular-dot"></div>
        <div className="circular-dot"></div>
        <div className="circular-dot"></div>
        <div className="circular-dot"></div>
        <div className="circular-dot"></div>
        <div className="circular-dot"></div>
        {props.getCentralButton ?? (props.centralButtonClicked ? (
          <div
            className={`
      w-[45px] h-[45px]
      text-red-400 bg-gradient-radial
      border-0.1 rounded-full hover:shadow-md cursor-pointer
      absolute translate-y-[200%]
      flex items-center justify-center
      `}
            onClick={props.centralButtonClicked}
          >
            <PiCloudArrowDownThin size={25} />
          </div>
        ) : (
          <div
            id="powerBtn"
            className={props.powerOff ? "power-off" : ""}
            onClick={props.onPowerBtnClicked}
          >
            <AiOutlinePoweroff />
          </div>
        ))}
        <Knob
          className="knob__slider nowheel"
          size={100}
          angleOffset={220}
          angleRange={280}
          min={props.min}
          max={props.max}
          onChange={(value: any) => {
            props.onValueChange(value * (props.stepSize || 1));
          }}
        >
          <Arc arcWidth={7} color="#FC5A96" radius={47.5} />
          <Pointer width={4} radius={40} type="circle" color="#ffff" />
        </Knob>
        <div style={{ position: "relative", display: "inline-block" }}>
          <div
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              backgroundColor: "rgba(0, 0, 0, 0)",
              fontFamily: '"Work Sans", sans-serif',
              color: "#fc5a96",
              fontSize: "25px",
              whiteSpace: "nowrap",
            }}
          >
            {formatNumber(props.value)}
          </div>
        </div>
      </div>
    </div>
  );
}
