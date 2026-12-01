import Pages from "./pages/Pages";
import { BrowserRouter } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import useStyleContext, {
  StyleContextProvider,
} from "./contexts/StyleContextProvider";
import { ReactFlowContextProvider } from "./contexts/ReactFlowContextProvider";
import "./index.css";
import "react-toastify/dist/ReactToastify.css";

function PagesLayout() {
  const { currentTheme } = useStyleContext();
  return (
    <div className={currentTheme}>
      <div className="h-screen overflow-hidden bg-main-bg dark:bg-main-dark-bg">
        <Pages />
      </div>
      <ToastContainer position="top-right" />
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowContextProvider>
      <StyleContextProvider>
        <BrowserRouter>
          <PagesLayout />
        </BrowserRouter>
      </StyleContextProvider>
    </ReactFlowContextProvider>
  );
}
