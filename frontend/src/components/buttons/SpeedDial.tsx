import SpeedDial from "@mui/material/SpeedDial";
import SpeedDialIcon from "@mui/material/SpeedDialIcon";
import SpeedDialAction from "@mui/material/SpeedDialAction";

/**
 *
 * @param props Array of actions to be displayed in the speed dial
 * @example
 * ```tsx
 * const defaultActions = [
 *    { icon: <FileCopyIcon />, name: "Copy" },
 *    { icon: <SaveIcon />, name: "Save" },
 *    { icon: <PrintIcon />, name: "Print" },
 *    { icon: <ShareIcon />, name: "Share" },
 * ];
 * ```
 * @returns
 */
export default function MUISpeedDial(props: {
  actions: { icon: React.ReactNode; name: string; sideEffect: () => void }[];
}) {
  return (
    <SpeedDial ariaLabel="SpeedDial basic example" icon={<SpeedDialIcon />}>
      {props.actions.map((action) => (
        <SpeedDialAction
          key={action.name}
          icon={action.icon}
          slotProps={{ tooltip: { title: action.name } }}
          onClick={action.sideEffect}
        />
      ))}
    </SpeedDial>
  );
}
