import * as React from "react";
import {
  allowedThemeColors,
  Theme,
  themeColors,
} from "./styleConfig";
import { ValidPageNamesType } from "../pages/Pages";
import { useStoredValue } from "../customHooks";

// This context provider deals with global variables for styling
// and global events for styling

// create the context
const StyleContext = React.createContext<{
  currentTheme: Theme;
  setCurrentTheme: (value: Theme) => void;
  windowWidth: number;
  isSidebarOpen: boolean;
  setIsSidebarOpen: (value: boolean) => void;
  mainColor: allowedThemeColors;
  setMainColor: (value: allowedThemeColors) => void;
  activePage: ValidPageNamesType;
  setActivePage: (value: ValidPageNamesType) => void;
}>({
  currentTheme: "light",
  setCurrentTheme: () => {},
  windowWidth: window.innerWidth,
  isSidebarOpen: true,
  setIsSidebarOpen: () => {},
  mainColor: themeColors[0].color,
  setMainColor: () => {},
  activePage: "Workflow Designer",
  setActivePage: () => {},
});

// create the provider component
export function StyleContextProvider({ children }: { children: React.ReactNode }) {
  const [currentTheme, setCurrentTheme] = useStoredValue<Theme>(
    "light",
    "currentTheme"
  );
  const [windowWidth, setWindowWidth] = React.useState<number>(window.innerWidth);
  const [isSidebarOpen, setIsSidebarOpen] = useStoredValue<boolean>(
    true,
    "isSidebarOpen"
  );
  const [mainColor, setMainColor] = useStoredValue<allowedThemeColors>(
    themeColors[0].color,
    "mainColor"
  );
  const [activePage, setActivePage] =
    React.useState<ValidPageNamesType>("Workflow Designer");

  React.useEffect(() => {
    const handleResize = () => {
      setWindowWidth(window.innerWidth);
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  React.useEffect(() => {
    if (windowWidth <= 900) {
      setIsSidebarOpen(false);
    }
  }, [windowWidth]);

  return (
    <StyleContext.Provider
      value={{
        currentTheme,
        setCurrentTheme,
        windowWidth,
        isSidebarOpen,
        setIsSidebarOpen,
        mainColor,
        setMainColor,
        activePage,
        setActivePage,
      }}
    >
      {children}
    </StyleContext.Provider>
  );
}

const useStyleContext = () => React.useContext(StyleContext);

export default useStyleContext;
