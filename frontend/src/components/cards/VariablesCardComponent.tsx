import * as React from "react";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import TabScrollButton, { type TabScrollButtonProps } from "@mui/material/TabScrollButton";
import Box from "@mui/material/Box";
import AirbnbSliderComponent from "../slider/AirbnbSlizer";

export const MAX_VARIABLE_ROWS = 10_000;

// ============================================================ //
//                                                              //
//   VARIABLE TAB SCROLL BUTTON                                 //
//                                                              //
//   Labels the tab strip's previous and next page controls.     //
//   MUI owns scrolling while selection events go to the page.   //
//                                                              //
// ============================================================ //
const VariableTabScrollButton = React.forwardRef<HTMLButtonElement, TabScrollButtonProps>(function VariableTabScrollButton(props, ref) {
  return <TabScrollButton {...props} ref={ref} component="button" type="button" aria-label={props.direction === "left" ? "Previous variables" : "Next variables"} />;
});

// ============================================================ //
//                                                              //
//   VARIABLES CARD COMPONENT                                   //
//                                                              //
//   Compact tabbed input card with a slider and footer pills.   //
//   The workflow page owns edits and the edit-modal contents.   //
//                                                              //
// ============================================================ //
export default function VariablesCardComponent(props: {
  header: React.ReactNode;
  variables: { port: string; name: string; label: React.ReactNode; values: unknown[]; error?: string; min: number; max: number }[];
  activePort: string;
  previewCount: number;
  fillContainer?: boolean;
  surfaceClassName?: string;
  onEventSelect: (port: string) => void;
  onEventFill: (port: string, value: number) => void;
  onEventLengthChange: (port: string, length: number) => void;
  onEventBoundsChange: (port: string, bound: "min" | "max", value: number) => void;
}) {
  const tabId = React.useId();
  return <div className={`flex flex-col rounded-2xl px-8 py-6 ${props.fillContainer
    ? "h-full w-full overflow-auto" : "w-[450px]"} ${props.surfaceClassName ?? "bg-white shadow-2xl"}`}>
    {props.header}
    <Box className="nodrag nowheel" sx={{ width: "100%", paddingTop: "20px" }} onKeyDown={event => event.stopPropagation()}>
      <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
        {/* A tab border stays aligned under canvas zoom, unlike MUI's viewport-measured indicator. */}
        <Tabs value={props.activePort} onChange={(_, port: string) => props.onEventSelect(port)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile slots={{ scrollButtons: VariableTabScrollButton }} aria-label="Variables"
          sx={{ minHeight: 48, "& .MuiTabs-indicator": { display: "none" } }}>
          {props.variables.map(variable => <Tab key={variable.port} value={variable.port} label={variable.label} title={variable.name} id={`${tabId}-${variable.port}-tab`} aria-controls={`${tabId}-${variable.port}-panel`}
            sx={{ textTransform: "none", whiteSpace: "nowrap", flexShrink: 0, minWidth: 190, maxWidth: "none", minHeight: 48, px: 2.5,
              borderRadius: "8px 8px 0 0", borderBottom: "2px solid transparent", transition: "background-color 180ms ease, color 180ms ease, border-color 180ms ease",
              "&.Mui-selected": { color: "#1976d2", backgroundColor: "#eaf4ff", borderBottomColor: "#1976d2" },
              "&.Mui-selected .text-gray-400": { color: "#1976d2" } }} />)}
        </Tabs>
      </Box>
      {props.variables.map(variable => <div key={variable.port} role="tabpanel" hidden={variable.port !== props.activePort} id={`${tabId}-${variable.port}-panel`} aria-labelledby={`${tabId}-${variable.port}-tab`}>
        {variable.port === props.activePort && <>
          <div className="min-h-[140px] flex items-center py-8">
            {variable.values.every(value => typeof value === "number") ? <div className="w-full"><p className="paragraph-text">Change Value</p><AirbnbSliderComponent minValue={variable.min} maxValue={variable.max} step={1}
              defaultValue={typeof variable.values[0] === "number" ? variable.values[0] : 0} onChange={value => props.onEventFill(variable.port, value)} /></div>
              : <p className="text-sm text-gray-500">Edit these values in Edit Card.</p>}
          </div>
          <pre aria-label={`${variable.name} preview`} className="mb-5 max-h-[72px] overflow-auto whitespace-pre-wrap break-all rounded-md bg-gray-50 p-2 text-xs text-gray-500">{JSON.stringify(variable.values.slice(0, props.previewCount))}</pre>
          {variable.values.length > props.previewCount && <p className="text-xs text-gray-400 mb-3">Showing {props.previewCount} of {variable.values.length} values</p>}
          {variable.error && <p role="alert" className="text-xs text-red-600 mb-3">{variable.error}</p>}
          <div className="flex items-center justify-between gap-3 text-xs text-gray-500">
            <label className="flex items-center gap-1 workflow-field bg-gray-100 rounded-full border-0.1 border-gray-300 px-2 py-1">min
              <input aria-label={`${variable.name} minimum`} type="number" className="bg-transparent text-black w-[48px] text-xs text-center" value={variable.min} onChange={event => { if (event.target.value !== "") props.onEventBoundsChange(variable.port, "min", Number(event.target.value)); }} />
            </label>
            <label className="flex items-center gap-1 workflow-field bg-gray-100 rounded-full border-0.1 border-gray-300 px-2 py-1">len
              <input aria-label={`${variable.name} length`} type="number" min={0} max={MAX_VARIABLE_ROWS} step={1} className="bg-transparent text-black w-[48px] text-xs text-center" value={variable.values.length} onChange={event => { if (event.target.value !== "") props.onEventLengthChange(variable.port, Number(event.target.value)); }} />
            </label>
            <label className="flex items-center gap-1 workflow-field bg-gray-100 rounded-full border-0.1 border-gray-300 px-2 py-1">max
              <input aria-label={`${variable.name} maximum`} type="number" className="bg-transparent text-black w-[48px] text-xs text-center" value={variable.max} onChange={event => { if (event.target.value !== "") props.onEventBoundsChange(variable.port, "max", Number(event.target.value)); }} />
            </label>
          </div>
        </>}
      </div>)}
    </Box>
  </div>;
}
