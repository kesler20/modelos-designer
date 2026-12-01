import * as React from "react";
import Box from "@mui/material/Box";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import FormControl from "@mui/material/FormControl";
import Select, { SelectChangeEvent } from "@mui/material/Select";

type Option = {
  name: string;
  value: string | number;
};
export default function BasicSelect(props: {
  options: Option[];
  optionCategory: string;
  defaultValue: string | number;
  onChange?: (event: SelectChangeEvent) => void;
}) {
  const [age, setAge] = React.useState(props.defaultValue);
  const handleChange = (event: SelectChangeEvent) => {
    setAge(event.target.value as string);
  };

  return (
    <Box sx={{ minWidth: 120 }}>
      <FormControl fullWidth>
        <InputLabel id="demo-simple-select-label">{props.optionCategory}</InputLabel>
        <Select
          labelId="demo-simple-select-label"
          id="demo-simple-select"
          value={age.toString()}
          label={props.optionCategory}
          onChange={handleChange}
        >
          {props.options.map((option, index) => {
            return (
              <MenuItem
                key={index}
                value={option.value}
                onClick={() => {
                  if (props.onChange) {
                    props.onChange({
                      target: { value: option.value },
                    } as SelectChangeEvent);
                  }
                }}
              >
                {option.name}
              </MenuItem>
            );
          })}
        </Select>
      </FormControl>
    </Box>
  );
}
