import React from "react";
import { useEffect, useId, useState } from "react";
import PlotBuilder from "../../../models/PlotBuilder";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";

export const TabPanel = (props: {
  children?: React.ReactNode;
  index: number;
  value: number;
  group: string;
}) => {
  const { children, value, index, group, ...other } = props;

  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      id={`${group}-panel-${index}`}
      aria-labelledby={`${group}-tab-${index}`}
      {...other}
    >
      {value === index && (
        <Box sx={{ p: 1 }}>
          <Typography>{children}</Typography>
        </Box>
      )}
    </div>
  );
};

const a11yProps = (group: string, index: number) => {
  return {
    id: `${group}-tab-${index}`,
    "aria-controls": `${group}-panel-${index}`,
  };
};

export const Panel = (props: {
  tabPanels: React.ReactNode[];
  tabNames: string[];
}) => {
  const [value, setValue] = useState(0);
  const group = useId();
  const selected = Math.min(value, props.tabNames.length - 1);

  const handleChange = (_: any, newValue: number) => {
    setValue(newValue);
  };

  return (
    <Box sx={{ width: "100%", maxWidth: "350px" }}>
      <Box
        sx={{
          borderBottom: 1,
          borderColor: "divider",
          width: "100%",
          display: "flex",
          justifyContent: "center",
        }}
      >
        <Tabs
          value={selected}
          onChange={handleChange}
          aria-label="Indicator series"
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
          sx={{ width: "100%" }}
        >
          {props.tabNames.map((propertyName, index) => {
            return (
              <Tab
                key={index}
                label={`${propertyName}`}
                {...a11yProps(group, index)}
                sx={{
                  maxWidth: "170px",
                }}
              />
            );
          })}
        </Tabs>
      </Box>
      {props.tabPanels.map((propertyTab, index) => {
        return (
          <TabPanel group={group} value={selected} index={index} key={index}>
            {propertyTab}
          </TabPanel>
        );
      })}
    </Box>
  );
};

export function IndicatorComponent(props: {
  name: string;
  dataPoints: number[];
  reference?: number;
  size?: { width: number; height: number };
  transparent?: boolean;
  hideTime?: boolean;
}) {
  const id = "indicator-" + useId().replace(/:/g, "");
  useEffect(() => {
    const indicator = new PlotBuilder(id);
    indicator.addIndicators(
      props.dataPoints.slice(-1)[0] || 0,
      props.reference,
      props.name,
      props.size
        ? props.size
        : {
            width: 250,
            height: 200,
          },
    );
    indicator.config.displayModeBar = false;
    indicator.addBackgroundColor(props.transparent ? "rgba(0,0,0,0)" : "#fafafa");
    indicator.constructInitialPlot();
  }, [id, props.dataPoints, props.name, props.reference, props.size, props.transparent]);

  return (
    <div
      id={id}
      className={`flex flex-col items-center justify-center w-full p-4 ${props.transparent ? "" : "shadow-lg bg-[#fafafa]"}`}
    >
      {!props.hideTime && <div className="flex-col items-center justify-center hidden md:flex">
        <h1 className="text-2xl">Time</h1>
        <h1 className="text-[2rem] font-semibold">
          {new Date().getHours()}: {new Date().getMinutes()}:{" "}
          {new Date().getSeconds()}
        </h1>
      </div>}
    </div>
  );
}

export default function Indicator(props: {
  dataSet: Record<string, number[]>;
  tabNames?: string[];
  size?: { width: number; height: number };
  references?: { [k: string]: number };
  transparent?: boolean;
  hideTime?: boolean;
}) {
  return (
    <div className={`w-full flex flex-col items-center justify-center rounded-lg p-2 ${props.transparent ? "" : "bg-white border-0.1"}`}>
      <Panel
        tabPanels={Object.keys(props.dataSet).map((column, index) => {
          return (
            <IndicatorComponent
              key={index}
              reference={props.references ? props.references[column] : undefined}
              name={column}
              size={props.size}
              transparent={props.transparent}
              hideTime={props.hideTime}
              dataPoints={props.dataSet[column]}
            />
          );
        })}
        tabNames={props.tabNames ?? Object.keys(props.dataSet)}
      />
    </div>
  );
}
