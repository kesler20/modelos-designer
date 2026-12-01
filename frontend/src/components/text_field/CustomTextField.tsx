import useStyleContext from "../../contexts/StyleContextProvider";
import "./CustomTextField.css";
import InputTextField from "./InputTextFiled";

export default function CustomTextField(props: {
  onChange?: (e: any) => void;
  placeHolderText?: string;
}) {
  const { currentTheme } = useStyleContext();
  if (currentTheme === "dark") {
    const placeholder = props.placeHolderText
      ? props.placeHolderText
      : "Enter Scan";
    return (
      <div className="inputBox">
        <input type="text" required onChange={props.onChange} />
        <span>{placeholder}</span>
      </div>
    );
  } else {
    return (
      <InputTextField
        placeHolderText={props.placeHolderText}
        onChange={props.onChange}
      />
    );
  }
}
