import useStyleContext from "../../contexts/StyleContextProvider";

const dropdownData = [
  {
    Id: "1",
    Time: "Lab 1",
  },
  {
    Id: "2",
    Time: "Lab 2",
  },
];

export default function DropDown(props: {
  dropdownData?: { Id: string; Time: string }[];
}) {
  const { currentTheme } = useStyleContext();
  return (
    <div className="w-28/ border-1 border-color px-2 py-1 rounded-md">
      <select id="time" aria-label="Lab" defaultValue="1" style={{ colorScheme: currentTheme }}>
        {(props.dropdownData ?? dropdownData).map(({ Id, Time }) => <option key={Id} value={Id}>{Time}</option>)}
      </select>
    </div>
  );
}
