import * as React from "react";
import Box from "@mui/material/Box";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import FormControl from "@mui/material/FormControl";
import Select, { SelectChangeEvent } from "@mui/material/Select";
import { GoDotFill } from "react-icons/go";

type Option = {
  name: string;
  value: string | number;
};

export default function MultiSelectDropdown(props: {
  options: Option[];
  defaultValue: string | number;
  selectedTraces?: string[];
  onChange?: (value: string) => void;
}) {
  const [age, setAge] = React.useState(props.defaultValue);
  const [selectedOptions, setSelectedOptions] = React.useState<string[]>(
    props.selectedTraces || []
  );

  const handleChange = (event: SelectChangeEvent) => {
    setAge(event.target.value as string);
  };

  const toggleOptionSelection = (value: string | number) => {
    if (props.onChange) {
      props.onChange(value.toString());
    }
    setSelectedOptions((prev) => {
      if (prev.includes(value.toString())) {
        return prev.filter((option) => option !== value.toString());
      } else {
        return [...prev, value.toString()];
      }
    });
  };

  return (
    <Box sx={{ minWidth: 120 }}>
      <FormControl fullWidth>
        <InputLabel id="demo-simple-select-label">{props.defaultValue}</InputLabel>
        <Select
          labelId="demo-simple-select-label"
          id="demo-simple-select"
          value={age.toString()}
          label={props.defaultValue}
          onChange={handleChange}
        >
          {props.options.map((option, index) => {
            return (
              <MenuItem
                key={index}
                value={option.value}
                onClick={() => toggleOptionSelection(option.value)}
              >
                {option.name}{" "}
                {selectedOptions.includes(option.value.toString()) ? (
                  <GoDotFill color="green" />
                ) : (
                  <GoDotFill color="red" />
                )}
              </MenuItem>
            );
          })}
        </Select>
      </FormControl>
    </Box>
  );
}
