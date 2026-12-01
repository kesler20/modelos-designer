import * as React from "react";
import Slider, {
  SliderThumb,
  SliderValueLabelProps,
} from "@mui/material/Slider";
import { styled } from "@mui/material/styles";
import Tooltip from "@mui/material/Tooltip";

const AirbnbSlider = styled(Slider)(({ theme }) => ({
  color: "#3a8589",
  height: 3,
  padding: "13px 0",
  "& .MuiSlider-thumb": {
    height: 27,
    width: 27,
    backgroundColor: "#fff",
    border: "1px solid mainColor",
    "&:hover": {
      boxShadow: "0 0 0 8px rgba(58, 133, 137, 0.16)",
    },
    "& .airbnb-bar": {
      height: 9,
      width: 1,
      backgroundColor: "mainColor",
      marginLeft: 1,
      marginRight: 1,
    },
  },
  "& .MuiSlider-track": {
    height: 3,
  },
  "& .MuiSlider-rail": {
    color: theme.palette.mode === "dark" ? "#bfbfbf" : "#d8d8d8",
    opacity: theme.palette.mode === "dark" ? undefined : 1,
    height: 3,
  },
}));

interface AirbnbThumbComponentProps extends React.HTMLAttributes<unknown> {}

const AirbnbThumbComponent = React.forwardRef<HTMLSpanElement, AirbnbThumbComponentProps>(function AirbnbThumbComponent(props, ref) {
  const { children, ...other } = props;
  return (
    <SliderThumb {...other} ref={ref}>
      {children}
      <span className="airbnb-bar" />
      <span className="airbnb-bar" />
      <span className="airbnb-bar" />
    </SliderThumb>
  );
});

const ValueLabelComponent = React.memo((props: SliderValueLabelProps) => {
  const { children, value } = props;
  return (
    <Tooltip open={props.open} enterTouchDelay={0} placement="top" title={value}>
      {children}
    </Tooltip>
  );
});

export default function AirbnbSliderComponent(props: {
  minValue: number;
  maxValue: number;
  defaultValue: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const [value, setValue] = React.useState<number>(props.defaultValue);

  const handleChange = (_: Event, newValue: number | number[]) => {
    setValue(newValue as number);
    props.onChange(newValue as number);
  };

  React.useEffect(() => {
    setValue(props.defaultValue);
  }, [props.defaultValue]);

  return (
    <AirbnbSlider
      value={value}
      onChange={handleChange}
      slots={{
        thumb: AirbnbThumbComponent,
        valueLabel: ValueLabelComponent,
      }}
      min={props.minValue}
      max={props.maxValue}
      defaultValue={props.defaultValue}
      step={props.step}
      valueLabelDisplay="auto"
    />
  );
}
