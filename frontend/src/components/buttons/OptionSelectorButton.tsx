import { useEffect, useState } from "react";

type ActiveOption = {
  name: string;
  sideEffect: any;
  icon: React.ReactNode;
};

export default function OptionSelectorButton(props: {
  options: ActiveOption[];
  primary: boolean;
  wide?: boolean;
  blue?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeOption, setActiveOption] = useState(props.options[0]);

  const handleChangeActiveOption = (option: ActiveOption) => {
    setActiveOption(option);
    setOpen(false);
  };

  if (!props.primary) {
    useEffect(() => {
      setActiveOption(props.options[0]);
    }, [props.options]);
  }

  return (
    <div className="flex flex-col items-center justify-center">
      {props.primary ? (
        <button
          className="btn h-[40px] text-[17px] px-4 w-[160px] disabled:opacity-50"
          disabled={props.disabled}
          style={props.blue ? { background: "linear-gradient(90deg, #00c6f6, #003fbd)" } : undefined}
          onClick={() => props.options[0].sideEffect()}
        >
          <div className="flex justify-center items-center w-full">
            {props.options[0].name}
            {props.options[0].icon}
          </div>
        </button>
      ) : (
        <span className={`inline-flex overflow-hidden rounded-md border bg-gray-50 shadow-lg h-[40px] ${props.wide ? "w-[176px]" : "w-[160px]"}`}>
          <button
            className="inline-block whitespace-nowrap border-e px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 focus:relative w-[70%]"
            onClick={() => activeOption.sideEffect()}
          >
            {activeOption.name}
          </button>
          <button
            className="inline-block px-4 py-2 text-gray-500 hover:bg-gray-100 focus:relative"
            title={`${activeOption.name} Canvas`}
            onClick={() => setOpen((prev) => !prev)}
          >
            {activeOption.icon}
          </button>
        </span>
      )}
      {open && (
        <div className="w-[140px] h-auto bg-white border-0.1 flex items-start flex-col justify-start pb-2">
          {props.options.map((option) => (
            <p
              className="text-gray-500 text-xs p-2 pl-4 hover:bg-gray-100 w-full rounded-lg cursor-pointer"
              onClick={() => handleChangeActiveOption(option)}
            >
              {option.name}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
