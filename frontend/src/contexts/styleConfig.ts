/** Shared appearance definitions. */
export type allowedThemeColors =
  | "#03C9D7"
  | "#1A97F5"
  | "#03C9D7"
  | "#7352FF"
  | "#FF5C8E"
  | "#1E4DB7"
  | "#FB9678";

export const themeColors: { name: string; color: allowedThemeColors }[] = [
  {
    name: "default-theme",
    color: "#03C9D7",
  },
  {
    name: "blue-theme",
    color: "#1A97F5",
  },
  {
    name: "purple-theme",
    color: "#7352FF",
  },
  {
    name: "red-theme",
    color: "#FF5C8E",
  },
  {
    name: "indigo-theme",
    color: "#1E4DB7",
  },
  {
    color: "#FB9678",
    name: "orange-theme",
  },
];

export type Theme = "light" | "dark";
