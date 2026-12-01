import {
  ChartOptions,
  Chart,
  Tooltip,
  Legend,
  LineElement,
  PointElement,
  LineController,
  LinearScale,
  TimeScale,
  Filler,
  ScatterController,
} from "chart.js";
import { Scatter } from "react-chartjs-2";
import zoomPlugin from "chartjs-plugin-zoom";
import "chartjs-adapter-date-fns";
import annotationPlugin from "chartjs-plugin-annotation";
import EmptySVG from "../../../assets/Goodies - Nope.png";
import { predefinedColors } from "./LineChart";

Chart.register(
  LineElement,
  PointElement,
  LineController,
  LinearScale,
  TimeScale,
  Tooltip,
  Legend,
  Filler,
  ScatterController,
  zoomPlugin,
  annotationPlugin,
);

export default function ScatterPlotComponent(props: {
  dataSet: Record<string, number[]>;
  maxWindowSize: number;
  removeAnimations?: boolean;
  xAxis?: string;
  customColors?: Record<string, string>; // the name of the dataSet column and the color to use.
  verticalLines?: { value: number | Date; name: string; color?: string }[]; // x-axis values to draw vertical lines at.
  horizontalLines?: {
    value: number;
    name: string;
    yAxisID: number;
    color?: string;
  }[];
  pointRadius?: number;
  removeZoom?: boolean;
  dashedLines?: string[]; // names of dataSet columns to render as dashed lines.
}) {
  if (Object.keys(props.dataSet).length === 0) {
    return (
      <div className="flex items-center justify-center w-full min-h-[300px] h-full bg-gray-50 flex-col border-dotted border-4 border-gray-200">
        <h1 className="text-2xl text-gray-500">No Data Found</h1>
        <img src={EmptySVG} alt="Empty State Icon" className="w-[200px] h-[200px]" />
      </div>
    );
  }

  const getColor = (colName: string, colIndex: number): string => {
    if (props.customColors && props.customColors[colName]) {
      return props.customColors[colName];
    }
    return predefinedColors[colIndex];
  };

  const datasets = Object.keys(props.dataSet).map((colName, colIndex) => {
    const series = props.dataSet[colName].slice(-props.maxWindowSize);
    const color = getColor(colName, colIndex);
    let data: { x: number; y: number }[] = [];

    if (props.xAxis && props.dataSet[props.xAxis]) {
      const xSeries = props.dataSet[props.xAxis].slice(-props.maxWindowSize);
      const len = Math.min(series.length, xSeries.length);
      const ySlice = series.slice(series.length - len);
      const xSlice = xSeries.slice(xSeries.length - len);
      data = ySlice.map((row, i) => ({ x: xSlice[i], y: row }));
    } else {
      // Fallback to using the index as X Axis
      data = series.map((row, i) => ({ x: i, y: row }));
    }

    return {
      label: colName,
      data,
      backgroundColor: color,
      pointRadius: props.pointRadius ?? 2,
      borderDash: props.dashedLines?.includes(colName) ? [2, 2] : undefined,
      borderColor: color,
      // Bind to proper y-axis
      yAxisID: colIndex > 0 ? `y${colIndex + 1}` : "y",
    } as const;
  });

  const yAxis = Object.keys(props.dataSet).some(
    (colName) => props.dataSet[colName].length === 0,
  )
    ? {
        y: {
          title: {
            display: true,
            text: "Values",
            color: "rgb(154,153,145)",
          },
        },
      }
    : Object.fromEntries(
        Object.keys(props.dataSet).map((colName, index) => {
          return [
            index > 0 ? `y${index + 1}` : "y",
            {
              title: {
                display: true,
                text: colName,
                color: "rgb(154,153,145)",
              },
              position: index % 2 === 0 ? "left" : "right",
              // Show gridlines only on the primary axis
              grid: {
                drawOnChartArea: index === 0,
              },
            },
          ];
        }),
      );

  const options: ChartOptions<"scatter"> = {
    animation: props.removeAnimations === true ? false : undefined,
    responsive: true,
    scales: {
      ...yAxis,
      x: {
        type: "linear" as const,
        ticks: {
          color: "rgb(174,173,165)",
        },
        title: {
          display: true,
          text: props.xAxis || "Index",
          color: "rgb(154,153,145)",
        },
      },
    },

    interaction: {
      mode: "nearest",
      axis: "x",
      intersect: false,
    },

    plugins: {
      legend: {
        display: true,
        labels: {
          color: "rgb(154,153,145)",
        },
      },

      tooltip: {
        enabled: true,
      },

      zoom:
        props.removeZoom === true
          ? undefined
          : {
              pan: {
                enabled: true,
                mode: "x",
              },
              zoom: {
                wheel: {
                  enabled: true,
                  speed: 0.1,
                },
                pinch: {
                  enabled: true,
                },
                mode: "x",
              },
            },

      annotation: {
        annotations: Object.fromEntries([
          ...(props.verticalLines?.map((vLineMetadata, id) => {
            return [
              id === 0 ? "vline" : `vline${id}`,
              {
                type: "line",
                xMin: vLineMetadata.value as any,
                xMax: vLineMetadata.value as any,
                borderColor: vLineMetadata.color || "#E74C3C",
                borderWidth: 2,
                borderDash: [6, 6],
                xScaleID: "x",
                label: {
                  display: true,
                  content: vLineMetadata.name,
                  color: vLineMetadata.color || "#E74C3C",
                  backgroundColor: "rgba(255,255,255,0.8)",
                },
              },
            ];
          }) || []),
          ...(props.horizontalLines?.map((hLineMetadata, id) => {
            return [
              id === 0 ? "hline" : `hline${id}`,
              {
                type: "line",
                yMin: hLineMetadata.value,
                yMax: hLineMetadata.value,
                borderColor: hLineMetadata.color || "#E74C3C",
                borderWidth: 2,
                borderDash: [6, 6],
                yScaleID:
                  hLineMetadata.yAxisID === 0 ? "y" : `y${hLineMetadata.yAxisID}`,
                label: {
                  display: true,
                  content: hLineMetadata.name,
                  color: hLineMetadata.color || "#E74C3C",
                  backgroundColor: "rgba(255,255,255,0.8)",
                },
              },
            ];
          }) || []),
        ]),
      },
    },
  };

  return (
    <Scatter
      data={{
        datasets: datasets,
      }}
      options={options}
    />
  );
}
