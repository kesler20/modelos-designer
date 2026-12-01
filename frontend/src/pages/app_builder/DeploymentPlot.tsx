import * as React from "react";
import type { AppData, AppPlot } from "../../../../shared/apps";
import type { DeploymentStatus } from "../../../../shared/deployment";
import { plotSeries } from "./appData";
import Indicator from "../../components/charts/plotlyjs/Indicator";

type Plotly = {
  react: (element: HTMLElement, traces: unknown[], layout: unknown, config: unknown) => Promise<unknown>;
  purge: (element: HTMLElement) => void;
  Plots: { resize: (element: HTMLElement) => void };
};

type PlotProps = { plot: AppPlot; deployment: DeploymentStatus; data: AppData; transparent?: boolean; compact?: boolean };
const compactIndicator = { width: 150, height: 110 };

export default function DeploymentPlot(props: PlotProps) {
  if (props.plot.type !== "indicator") return <Chart {...props} />;
  const series = plotSeries(props.plot, props.deployment, props.data);
  return <div className="min-h-0 flex-1 overflow-auto">
    {series.length ? <Indicator transparent={props.transparent} size={props.compact ? compactIndicator : undefined} hideTime={props.compact}
      dataSet={Object.fromEntries(series.map(item => [item.label, item.points.map(point => point.y)]))} />
      : <p className="p-3 text-center text-sm text-slate-500">No numeric results for this plot yet.</p>}
  </div>;
}

function Chart({ plot, deployment, data }: PlotProps) {
  const target = React.useRef<HTMLDivElement>(null);
  const series = React.useMemo(() => plotSeries(plot, deployment, data), [plot, deployment, data]);
  const plotly = (window as Window & { Plotly?: Plotly }).Plotly;
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    const element = target.current;
    if (!plotly || !element) return;
    const observer = new ResizeObserver(() => {
      if (element.offsetWidth && element.offsetHeight) {
        try { plotly.Plots.resize(element); } catch { /* Plotly has not mounted a chart yet. */ }
      }
    });
    observer.observe(element);
    return () => { observer.disconnect(); plotly.purge(element); };
  }, [plotly]);
  React.useEffect(() => {
    if (!plotly || !target.current || !series.length) return;
    let active = true;
    const traces = series.map(item => {
      const singlePoint = item.points.length === 1;
      return {
        name: item.label, x: item.points.map(point => point.x), y: item.points.map(point => point.y),
        type: item.type === "bar" ? "bar" : "scatter",
        mode: singlePoint ? "markers+text" : item.type === "scatter" ? "markers" : "lines",
        text: singlePoint ? [String(item.points[0].y)] : undefined,
        textposition: item.type === "bar" ? "auto" : "top center",
        cliponaxis: false,
        fill: item.type === "area" && !singlePoint ? "tozeroy" : undefined,
        marker: { color: item.color }, line: { color: item.color },
      };
    });
    void plotly.react(target.current, traces, {
      autosize: true, paper_bgcolor: "transparent", plot_bgcolor: "transparent",
      margin: { t: 16, r: 20, b: 56, l: 60 }, legend: { orientation: "h" }, barmode: "group",
      xaxis: { title: plot.xLabel, ...(plot.xScale === "log" ? { type: "log" } : {}) },
      yaxis: { title: plot.yLabel, type: plot.yScale },
    }, { displaylogo: false, displayModeBar: false, responsive: true }).then(() => {
      if (active) setError("");
    }).catch(() => { if (active) setError("Could not render this plot."); });
    return () => { active = false; };
  }, [plotly, plot, series]);
  return <div className="relative min-h-0 flex-1">
    <div ref={target} className="absolute inset-0" hidden={!series.length || !!error} aria-label={plot.name + " chart"} />
    {(!series.length || !plotly || error) && <p className="grid h-full place-items-center p-3 text-center text-sm text-slate-500">
      {error || (!series.length ? "No numeric results for this plot yet." : "Plotly is unavailable.")}
    </p>}
  </div>;
}
