import React from "react";
import { Radio } from "@mui/material";

export function SelectLinearAndLog(props: {
  onSelect: (value: "linear" | "log") => void;
}) {
  const [selectedValue, setSelectedValue] = React.useState("linear");

  const handleSelect = (value: "linear" | "log") => {
    setSelectedValue(value);
    props.onSelect(value);
  };

  return (
    <div className="flex items-center justify-center">
      <p>Linear</p>
      <Radio
        value="linear"
        checked={selectedValue === "linear"}
        name="radio-buttons"
        onClick={() => handleSelect("linear")}
      />
      <p>Log</p>
      <Radio
        value="log"
        checked={selectedValue === "log"}
        name="radio-buttons"
        onClick={() => handleSelect("log")}
      />
    </div>
  );
}

export function SelectColumnToFilterDimension(props: {
  onSelect: (value: "x" | "y" | "z" | "color" | "size") => void;
}) {
  const [selectedValue, setSelectedValue] = React.useState<
    "x" | "y" | "z" | "color" | "size"
  >("x");

  const handleSelect = (value: "x" | "y" | "z" | "color" | "size") => {
    setSelectedValue(value);
    props.onSelect(value);
  };

  return (
    <div className="flex items-center justify-center">
      <p>X</p>
      <Radio
        value="x"
        name="radio-buttons"
        checked={selectedValue === "x"}
        onClick={() => handleSelect("x")}
      />
      <p>Y</p>
      <Radio
        value="y"
        name="radio-buttons"
        checked={selectedValue === "y"}
        onClick={() => handleSelect("y")}
      />
      <p>Z</p>
      <Radio
        value="z"
        name="radio-buttons"
        checked={selectedValue === "z"}
        onClick={() => handleSelect("z")}
      />
      <p>Color</p>
      <Radio
        value="color"
        name="radio-buttons"
        checked={selectedValue === "color"}
        onClick={() => handleSelect("color")}
      />
      <p>Size</p>
      <Radio
        value="size"
        name="radio-buttons"
        checked={selectedValue === "size"}
        onClick={() => handleSelect("size")}
      />
    </div>
  );
}
