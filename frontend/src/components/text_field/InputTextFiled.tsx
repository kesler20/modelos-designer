import TextField from "@mui/material/TextField";

export default function InputTextField(props: {
  onChange?: (e: any) => void;
  placeHolderText?: string;
}) {
  return (
    <TextField
      id="outlined-basic"
      label={props.placeHolderText}
      variant="outlined"
      onChange={props.onChange}
    />
  );
}
