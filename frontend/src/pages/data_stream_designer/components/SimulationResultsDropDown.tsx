import { useEffect, useState } from "react";
import Fab from "@mui/material/Fab";
import LineChartPlotComponent, { predefinedColors } from "../../../components/charts/chartjs/LineChart";
import { BarElement, CategoryScale, Chart } from "chart.js";
import { Bar } from "react-chartjs-2";
import IndicatorPlotComponent from "../../../components/charts/plotlyjs/Indicator";
import { MdOutlineCloseFullscreen, MdOutlineOpenInFull } from "react-icons/md";
import { ReactFlowCanvas } from "@modelOS/schema";
import LoadingSpinner from "../../../components/animated_components/LoadingSpinner";
import { AiOutlineArrowDown, AiOutlineArrowUp } from "react-icons/ai";
import { FaBug, FaStop } from "react-icons/fa";
import ErrorSVG from "../../../assets/Goodies - Error.png";
import EmptySVG from "../../../assets/Goodies - Nope.png";
import { IoMdSync } from "react-icons/io";
import { prefectFlowRunUrl } from "../../../models/WorkflowInterface";

Chart.register(BarElement, CategoryScale);

const panels = ["Line Plot", "Indicator", "Bar Chart"] as const;
type Panel = typeof panels[number];
type OutputResults = { name: string; series: Record<string, number[]> };
export type SimulationResultsState =
  | "loading"
  | "error"
  | "empty"
  | "success"
  | "paused"
  | "closed";

export default function SimulationResults(props: {
  tableColumnThreshold: number;
  onEventTableColumnThreshold: (count: number) => void;
  schemaSyncing: boolean;
  onEventSyncSchemas: () => void;
  logRowCount: number;
  onEventLogRowCount: (count: number) => void;
  open: boolean;
  previewCount: number;
  onEventPreviewCount: (count: number) => void;
  prefectFlowRunId?: string;
  onClose: any;
  simulationResults: OutputResults[];
  simulationState: SimulationResultsState;
  onCloseButtonClicked: () => void;
  workflowCompiling: boolean;
  simulationBusy: boolean;
  canvasTitleDraft?: string;
  canvasTitleSaving: boolean;
  onEventTitleEdit: () => void;
  onEventTitleChange: (name: string) => void;
  onEventTitleCancel: () => void;
  onEventTitleSave: () => Promise<void>;
  currentCanvas: ReactFlowCanvas;
}) {
  const [panel, setPanel] = useState<Panel>("Line Plot");
  const [maxWindowSize, setMaxWindowSize] = useState(200);
  const [hideSettings, setHideSettings] = useState(true);
  const [openPanel, setOpenPanel] = useState(props.open);
  const [canvas, setCanvas] = useState<ReactFlowCanvas>(props.currentCanvas);

  useEffect(() => {
    setCanvas(props.currentCanvas);
  }, [props.currentCanvas]);

  useEffect(() => {
    setOpenPanel(props.open);
  }, [props.open]);

  const renderPanel = (output: OutputResults) => {
    switch (panel) {
      case "Line Plot":
        return (
          <div className="h-[300px] w-full">
            <LineChartPlotComponent
              fill={true}
              dataSet={output.series}
              maxWindowSize={maxWindowSize}
            />
          </div>
        );
      case "Indicator":
        return (
          <IndicatorPlotComponent dataSet={output.series} />
        );
      case "Bar Chart": {
        const values = Object.entries(output.series);
        return (
          <div className="h-[300px] w-full">
            <Bar aria-label={`${output.name} bar chart`} data={{
              labels: values.map(([name]) => name),
              datasets: [{
                label: "Latest value",
                data: values.map(([, series]) => series[series.length - 1]),
                backgroundColor: values.map((_, index) => predefinedColors[index % predefinedColors.length]),
              }],
            }} options={{
              responsive: true, maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: { y: { beginAtZero: true, title: { display: true, text: "Value" } } },
            }} />
          </div>
        );
      }
    }
  };

  return (
    <>
      {/* The simulation results top bar */}
      <div
        className={`
      simulation-toolbar w-[640px] max-w-[calc(100%-18px)] mb-8 min-h-[80px] mt-2 mr-[9px]
      absolute top-20 xl:top-0 right-0
      bg-[rgb(250,252,255)] border-gray-200 border-0.1 shadow-md z-50
      flex flex-col items-center justify-evenly rounded-2xl`}
      >
        {/* The plot and indicator toggle */}
        <div className="simulation-toolbar-row flex w-full items-center justify-between gap-3 sm:gap-8 px-3 sm:px-6 py-4">
          <Fab
            color="primary"
            size="small"
            className="shrink-0"
            sx={{ boxShadow: "none", "&:hover, &:active, &.Mui-focusVisible": { boxShadow: "none" } }}
            aria-label={hideSettings ? "Show simulation settings" : "Hide simulation settings"}
            aria-expanded={!hideSettings}
            onClick={() => setHideSettings((prevSetting) => !prevSetting)}
          >
            {hideSettings
              ? <AiOutlineArrowDown className="rotate-arrow" size={20} />
              : <AiOutlineArrowUp className="rotate-arrow" size={20} />}
          </Fab>

          {props.canvasTitleDraft === undefined ? <button type="button" title="Double-click to rename canvas" disabled={props.canvasTitleSaving} className="text-gray-500 max-w-[260px] min-w-0 truncate"
            onDoubleClick={props.onEventTitleEdit} onKeyDown={event => { if (event.key === "Enter" || event.key === "F2") props.onEventTitleEdit(); }}>{canvas.name}</button>
            : <input autoFocus aria-label="Canvas title" disabled={props.canvasTitleSaving} className="text-gray-500 w-[260px] min-w-0 border-b border-gray-300 bg-transparent" value={props.canvasTitleDraft}
              onChange={event => props.onEventTitleChange(event.target.value)}
              onKeyDown={event => { if (event.key === "Escape") props.onEventTitleCancel(); if (event.key === "Enter") event.currentTarget.blur(); }}
              onBlur={props.onEventTitleSave} />}

          <button
            className={`
            text-gray-600
            flex items-center justify-center
            hover:bg-gray-100 focus:relative
            w-[40px] h-[40px] shrink-0
            border-[1px] border-gray-300 bg-[rgb(250,252,255)]
            rounded-full`}
            onClick={() => setOpenPanel((prevOpen) => !prevOpen)}
          >
            {openPanel ? <MdOutlineOpenInFull /> : <MdOutlineCloseFullscreen />}
          </button>

          {props.simulationState !== "closed" && (
            <div
              className={`w-[40px] h-[40px] shrink-0 rounded-full
                          flex items-center justify-center 
                          hover:cursor-pointer hover:bg-gray-200
                          bg-fourth-color bg-[rgb(250,252,255)] 
                          border-[1px] border-gray-300
                        `}
              onClick={() => props.onCloseButtonClicked()}
            >
              <FaStop className="text-gray-800 rotate-arrow" size={20} />
            </div>
          )}

          <button type="button" aria-label="Sync canvas node schemas" title="Sync canvas node schemas"
            disabled={props.schemaSyncing || props.simulationBusy || props.workflowCompiling}
            onClick={props.onEventSyncSchemas}
            className="w-[40px] h-[40px] rounded-full shrink-0 flex items-center justify-center hover:bg-gray-200 border border-gray-300 bg-[rgb(250,252,255)] text-gray-600 disabled:opacity-40">
            <IoMdSync className={props.schemaSyncing ? "animate-spin" : ""} />
          </button>
          <a aria-label="Debug latest simulation" title="Open this simulation in Prefect"
            aria-disabled={!props.prefectFlowRunId || props.simulationBusy}
            tabIndex={!props.prefectFlowRunId || props.simulationBusy ? -1 : 0}
            href={props.prefectFlowRunId && !props.simulationBusy ? prefectFlowRunUrl(props.prefectFlowRunId) : undefined}
            target="_blank" rel="noopener noreferrer"
            className={`
            w-[40px] h-[40px] rounded-full
            flex items-center justify-center 
            hover:cursor-pointer hover:bg-gray-200
            bg-fourth-color bg-[rgb(250,252,255)]
            border-[1px] border-gray-300
            aria-disabled:opacity-40 aria-disabled:cursor-default shrink-0
            `}
          >
            <FaBug />
          </a>
        </div>
        <div
          className={`${
            hideSettings
              ? "hidden"
              : "flex flex-col items-center justify-center m-2 w-full mr-12"
          }`}
        >
          <div className="w-1/2 m-2">
            <label className="block text-sm font-medium text-gray-500">Number of Values to Display
              <input aria-label="Number of Values to Display" type="number" min={1} step={1} value={maxWindowSize} className="block w-full mt-2 rounded border border-gray-300 bg-white p-2 text-gray-700"
                onChange={event => { const count = event.target.valueAsNumber; if (Number.isSafeInteger(count) && count > 0) setMaxWindowSize(count); }} />
            </label>
            <label className="block mt-3 text-sm font-medium text-gray-500">Rows to log
              <input aria-label="Rows to log" type="number" min={1} step={1} value={props.logRowCount} className="block w-full mt-2 rounded border border-gray-300 bg-white p-2 text-gray-700"
                onChange={event => { const count = event.target.valueAsNumber; if (Number.isSafeInteger(count) && count > 0) props.onEventLogRowCount(count); }} />
              <span className="text-xs">Applies to new simulations. Payload downloads contain all rows.</span>
            </label>
            <label className="block mt-3 text-sm font-medium text-gray-500">Number of Values to Preview
              <input aria-label="Number of Values to Preview" type="number" min={1} step={1} value={props.previewCount} className="block w-full mt-2 rounded border border-gray-300 bg-white p-2 text-gray-700"
                onChange={event => { const count = event.target.valueAsNumber; if (Number.isSafeInteger(count) && count > 0) props.onEventPreviewCount(count); }} />
            </label>
            <label className="block mt-3 text-sm font-medium text-gray-500">Columns before matrix output
              <input aria-label="Columns before matrix output" type="number" min={1} step={1} value={props.tableColumnThreshold} className="block w-full mt-2 rounded border border-gray-300 bg-white p-2 text-gray-700"
                onChange={event => { const count = event.target.valueAsNumber; if (Number.isSafeInteger(count) && count > 0) props.onEventTableColumnThreshold(count); }} />
            </label>
          </div>
        </div>
      </div>

      {/* The simulation results dropdown panel */}
      {openPanel && (
        <div
          className={`
      w-[640px] max-w-[calc(100%-18px)] h-[calc(100vh-80px)] xl:h-screen absolute top-20 xl:top-0 right-0 mr-[9px]
        bg-[rgb(248,250,253)] border-gray-200 border-0.1 shadow-md
      flex flex-col overflow-hidden pt-24
      transition-all ease-in-out duration-700
      `}
          style={{
            paddingTop: openPanel ? (hideSettings ? "6rem" : "480px") : "0px",
          }}
        >
          <div className="min-h-0 flex-1 overflow-y-auto">
          {(props.workflowCompiling || props.simulationState === "loading") && <div className="flex justify-center p-8"><LoadingSpinner size={100} /></div>}
          {props.simulationState === "error" && (
            <div className="mx-auto flex items-center justify-center w-[90%] h-[300px] bg-[rgb(238,240,243)] flex-col border-dotted border-4 border-gray-200">
              <h1 className="text-2xl text-gray-500">Retry or Update the Canvas</h1>
              <img
                src={ErrorSVG}
                alt="Error State Icon"
                className="w-[200px] h-[200px]"
              />
            </div>
          )}
          {props.simulationState === "empty" && (
            <div className="mx-auto flex items-center justify-center w-[90%] h-[300px] bg-[rgb(238,240,243)] flex-col border-dotted border-4 border-gray-200">
              <h1 className="text-2xl text-gray-500">
                No Simulation Results to Display
              </h1>
              <img
                src={EmptySVG}
                alt="Empty State Icon"
                className="w-[200px] h-[200px]"
              />
            </div>
          )}
          {(props.simulationState === "success" ||
            props.simulationState === "paused") && props.simulationResults.length > 0 && (
            <>
              <nav aria-label="Result views" className="sticky top-0 z-10 flex justify-center border-b border-gray-200 bg-[rgb(248,250,253)] p-2">
                <div className="inline-flex rounded-md border bg-white shadow-sm">
                  {panels.map(view => <button key={view} type="button" aria-pressed={panel === view}
                    className="px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 aria-pressed:bg-gray-100"
                    onClick={() => setPanel(view)}>{view}</button>)}
                </div>
              </nav>
              <div className="space-y-8 px-6 py-5">
                {props.simulationResults.map(output => <section key={output.name} aria-label={`${output.name} results`}
                  className="min-w-0">
                  <h2 className="mb-2 text-center text-base font-normal text-gray-500">{output.name}</h2>
                  {panel === "Bar Chart" && <p className="text-center text-xs text-gray-500">Latest value per series</p>}
                  {renderPanel(output)}
                </section>)}
              </div>
            </>
          )}
          </div>
        </div>
      )}
    </>
  );
}
