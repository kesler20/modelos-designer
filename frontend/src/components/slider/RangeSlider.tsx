import React from "react";

import Slider from "@mui/material/Slider";
import { styled } from "@mui/material/styles";

const PrettoSlider = styled(Slider)({
  color: "#52af77",
  height: 8,
  "& .MuiSlider-track": {
    border: "none",
  },
  "& .MuiSlider-thumb": {
    height: 24,
    width: 24,
    backgroundColor: "#fff",
    border: "2px solid mainColor",
    "&:focus, &:hover, &.Mui-active, &.Mui-focusVisible": {
      boxShadow: "inherit",
    },
    "&:before": {
      display: "none",
    },
  },
  "& .MuiSlider-valueLabel": {
    lineHeight: 1.2,
    fontSize: 12,
    background: "unset",
    padding: 0,
    width: 32,
    height: 32,
    borderRadius: "50% 50% 50% 0",
    backgroundColor: "#52af77",
    transformOrigin: "bottom left",
    transform: "translate(50%, -100%) rotate(-45deg) scale(0)",
    "&:before": { display: "none" },
    "&.MuiSlider-valueLabelOpen": {
      transform: "translate(50%, -100%) rotate(-45deg) scale(1)",
    },
    "& > *": {
      transform: "rotate(45deg)",
    },
  },
});

export default function RangeSlider(props: {
  name: string;
  minValue: number;
  maxValue: number;
  onChange: (value: number | number[]) => void;
  step?: number;
}) {
  const [value, setValue] = React.useState<number[]>([
    props.minValue,
    props.maxValue,
  ]);

  React.useEffect(() => {
    setValue([props.minValue, props.maxValue]);
  }, [props.minValue, props.maxValue]);

  const handleChange = (newValue: number | number[]) => {
    setValue(newValue as number[]);
    props.onChange(value);
  };

  return (
    <div className="flex w-full flex-col">
      {props.name && <p className="paragraph-text">{props.name}</p>}
      <PrettoSlider
        valueLabelDisplay="auto"
        aria-label="pretto slider"
        defaultValue={value}
        value={value}
        min={props.minValue}
        max={props.maxValue}
        onChange={(_, value) => handleChange(value)}
        step={props.step}
      />
    </div>
  );
}
