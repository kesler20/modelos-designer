import {
  ChartData,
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
} from "chart.js";
import { Line } from "react-chartjs-2";
import zoomPlugin from "chartjs-plugin-zoom";
import "chartjs-adapter-date-fns";
import annotationPlugin from "chartjs-plugin-annotation";
import EmptySVG from "../../../assets/Goodies - Nope.png";

Chart.register(
  LineElement,
  PointElement,
  LineController,
  LinearScale,
  TimeScale,
  Tooltip,
  Legend,
  Filler,
  zoomPlugin,
  annotationPlugin,
);

export const predefinedColors: string[] = [
  "rgba(54, 162, 235, 0.3)", // Light Blue
  "#BB8FCE", // Light Lavender
  "#F1C40F", // Yellow
  "#1F618D", // Steel Blue
  "#2ECC71", // Emerald Green
  "#8E44AD", // Purple
  "#33A1FF", // Sky Blue
  "#28B463", // Green
  "#FFCD33", // Amber
  "#FF5733", // Red-Orange
  "#E74C3C", // Bright Red
  "#3498DB", // Light Blue
  "#F39C12", // Orange
  "#9B59B6", // Lavender
  "#1ABC9C", // Teal
  "#C0392B", // Dark Red
  "#2980B9", // Ocean Blue
  "#D35400", // Dark Orange
  "#2E86C1", // Medium Blue
  "#7D3C98", // Deep Purple
  "#DC7633", // Burnt Orange
  "#AF7AC5", // Soft Purple
  "#48C9B0", // Aquamarine
  "#D68910", // Golden Orange
  "#B03A2E", // Dark Red
  "#16A085", // Turquoise
  "#CA6F1E", // Dark Amber
  "#5DADE2", // Baby Blue
  "#138D75", // Sea Green
  "#E74C3C", // Red
  "#E67E22", // Carrot Orange
  "#F5B041", // Light Orange
  "#2C3E50", // Midnight Blue
  "#52BE80", // Pastel Green
  "#CD6155", // Salmon
  "#9C640C", // Mustard
  "#7FB3D5", // Light Sky Blue
  "#F4D03F", // Bright Yellow
  "#2471A3", // Deep Blue
  "#85C1E9", // Pale Blue
];

const toRgba = (color: string, alpha: number): string => {
  if (!color.startsWith("#")) return color;
  const hex = color.slice(1);
  const norm =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex;
  const int = parseInt(norm, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export default function LineChartPlotComponent(props: {
  dataSet: Record<string, number[]>;
  maxWindowSize: number;
  removeAnimations?: boolean;
  removeZoom?: boolean;
  fill?: boolean;
  xAxis?: string;
  customColors?: Record<string, string>; // the name of the dataSet column and the color to use.
  dashedLines?: string[]; // the names of the dataSet columns to render as dotted lines.
  verticalLines?: { value: number | Date; name: string; color?: string }[]; // x-axis values to draw vertical lines at.
  horizontalLines?: {
    value: number;
    name: string;
    yAxisID: number;
    color?: string;
  }[];
  shadedRegions?: {
    start: number | Date;
    yAxisID: number;
    end: number | Date;
    color?: string;
  }[];
  pointRadius?: number;
  tension?: number;
}) {
  if (Object.keys(props.dataSet).length === 0) {
    return (
      <div className="flex items-center justify-center w-full min-h-[300px] h-full bg-gray-50 flex-col border-dotted border-4 border-gray-200">
        <h1 className="text-2xl text-gray-500">No Data Found</h1>
        <img src={EmptySVG} alt="Empty State Icon" className="w-[200px] h-[200px]" />
      </div>
    );
  }

  // Prefer customColors[colName] if present; else fallback to predefinedColors[colIndex] (no modulo)
  const getColor = (colName: string, colIndex: number): string => {
    if (props.customColors && props.customColors[colName]) {
      return props.customColors[colName];
    }
    return predefinedColors[colIndex];
  };

  // Chart Data is an object which requires dataSets and labels.
  let chartData: ChartData<"line">;

  // For index/column x-axis we provide {x,y} pairs and use a linear scale
  chartData = {
    labels: [],
    datasets: Object.keys(props.dataSet).map((colName, colIndex) => {
      const series = props.dataSet[colName].slice(-props.maxWindowSize);

      let data: { x: number; y: number }[] = [];

      if (props.xAxis && props.dataSet[props.xAxis]) {
        const xSeries = props.dataSet[props.xAxis].slice(-props.maxWindowSize);
        const len = Math.min(series.length, xSeries.length);
        const ySlice = series.slice(series.length - len);
        const xSlice = xSeries.slice(xSeries.length - len);
        data = ySlice.map((row, i) => ({ x: xSlice[i], y: row }));
      } else {
        // Fallback to index if config invalid
        data = series.map((row, i) => ({ x: i, y: row }));
      }

      const color = getColor(colName, colIndex);

      return {
        label: colName,
        data,
        backgroundColor: props.fill ? toRgba(color, 0.2) : color,
        borderColor: color,
        borderWidth: 2,
        tension: props.tension ?? 0,
        pointRadius: props.pointRadius ?? 2,
        fill: props.dashedLines?.includes(colName) ? false : !!props.fill,
        borderDash: props.dashedLines?.includes(colName) ? [2, 2] : undefined,
        // Bind to proper y-axis
        yAxisID: colIndex > 0 ? `y${colIndex + 1}` : "y",
      } as any;
    }) as any,
  };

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

  const options: ChartOptions<"line"> = {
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
          // Add shaded regions across full chart height on primary y-axis
          ...(props.shadedRegions?.map((region, id) => {
            const yScaleID = region.yAxisID === 0 ? "y" : `y${region.yAxisID}`;
            return [
              id === 0 ? "region" : `region${id}`,
              {
                type: "box",
                xMin: region.start as any,
                xMax: region.end as any,
                yScaleID: yScaleID,
                // Use scriptable values to span the full visible range of the primary y-scale
                yMin: (ctx: any) => ctx.chart.scales[yScaleID]?.min,
                yMax: (ctx: any) => ctx.chart.scales[yScaleID]?.max,
                backgroundColor: region.color || "#BDFDDC",
                borderWidth: 0,
              } as any,
            ];
          }) || []),
        ]),
      },
    },
  };

  return <Line data={chartData} options={options} />;
}
