import { IoIosArrowForward } from "react-icons/io";
import { RiNodeTree } from "react-icons/ri";
import { useEffect } from "react";
import { MdModeEdit, MdOutlineDeleteForever } from "react-icons/md";
import { selectCanvasModalMachine } from "./machines/selectCanvasModalMachine";
import { useMachine } from "@xstate/react";
import LoadingSpinner from "../../components/animated_components/LoadingSpinner";
import { ReactFlowCanvas } from "@modelOS/schema";
import ErrorSVG from "../../assets/Goodies - Error.png";
import EmptyList from "../../components/empty/EmptyList";
import Header from "../../components/header/Header";
import useStyleContext from "../../contexts/StyleContextProvider";
import FileStorage from "../../models/FileStorage";

function SectionTitle(props: { title: string }) {
  return (
    <div className="flex w-full justify-start items-center text-gray-500">
      <div
        className={`
              flex justify-center items-center
              w-[40px] h-[40px]
              bg-gray-600
              rounded-full text-gray-200
              ml-2 mr-4`}
      >
        <IoIosArrowForward size={20} />
      </div>
      <p className="text-2xl">{props.title}</p>
    </div>
  );
}

export default function SelectCanvasPage(props: {
  startCreating: boolean;
  onCanvasSelected: (canvas: ReactFlowCanvas) => void;
}) {
  const { mainColor } = useStyleContext();
  const [state, send] = useMachine(selectCanvasModalMachine, { input: { startCreating: props.startCreating } });

  console.log("Current State", state.value);

  useEffect(() => {
    if (state.matches("closeForm")) {
      props.onCanvasSelected(state.context.currentCanvas);
    }
  }, [state]);

  const checkIfResourceAlreadyExistAndWarnUser = async (resourceName: string) => {
    const fileStorage = new FileStorage();
    const { result } = await fileStorage.READ<ReactFlowCanvas>({
      folder: "Canvas",
      filename: `${resourceName}.json`,
    });

    if (!result) return true;

    return window.confirm("Resource Already Exists! Do you want to overwrite it?");
  };

  return (
    <div className="h-screen flex items-start justify-center">
      {state.matches("getCanvasNameModalOpen") && (
        <div className="designer-glass designer-picker flex items-center justify-center flex-col max-w-[60%] h-auto w-full mt-11 p-12 rounded-3xl">
          <SectionTitle title="Enter Canvas Name" />
          <div className="m-4 w-full border-solid border-gray-200 border-0.1" />
          <div className="flex items-center justify-start w-full gap-6">
            <input
              type="text"
              className="border-2 border-gray-200 w-[400px] h-[40px] p-4 rounded-2xl"
              placeholder="Enter Canvas Name"
              value={state.context.currentCanvas.name}
              onChange={(e) => {
                send({
                  type: "ADD_USER_INFO",
                  value: e.target.value,
                });
              }}
            />
            <button
              type="button"
              style={{
                backgroundColor: mainColor,
                color: "white",
                borderRadius: "10px",
              }}
              className="text-44 p-3 w-24 hover:drop-shadow-lg"
              disabled={!state.context.currentCanvas.name.trim()}
              onClick={async () => {
                if (await checkIfResourceAlreadyExistAndWarnUser(state.context.currentCanvas.name)) {
                  send({ type: "SUBMIT" });
                }
              }}
            >
              Submit
            </button>
            <button
              type="button"
              style={{
                backgroundColor: "rgb(153, 171, 180)",
                color: "white",
                borderRadius: "10px",
              }}
              className="text-44 p-3 w-24 hover:drop-shadow-lg"
              onClick={() => send({ type: "BACK" })}
            >
              Back
            </button>
          </div>
        </div>
      )}
      {state.matches("failed") && (
        <div
          className={`
      flex items-center justify-center flex-col
      max-w-[60%] h-auto w-full mt-11
      p-8 designer-glass designer-picker rounded-3xl`}
        >
          {/* Select Canvas Title */}
          <div className="flex items-center w-full">
            <SectionTitle title="There is a problem with our servers!" />
            <button
              type="button"
              style={{
                backgroundColor: mainColor,
                color: "white",
                borderRadius: "10px",
              }}
              className="text-44 p-3 w-24 hover:drop-shadow-lg mr-5"
              onClick={() => send({ type: "RESET" })}
            >
              Retry
            </button>
          </div>
          <div className="m-4 w-full border-solid border-gray-200 border-0.1" />

          {/* Error state icon */}
          {state.context.canvasesFetchedFromDB.length === 0 && (
            <div className="flex items-center justify-center w-full h-[300px] bg-gray-50 flex-col border-dotted border-4 border-gray-200">
              <h1 className="text-2xl text-gray-500">
                Retry or Create a New Canvas
              </h1>
              <img
                src={ErrorSVG}
                alt="Error State Icon"
                className="w-[200px] h-[200px]"
              />
            </div>
          )}
        </div>
      )}
      {state.matches("fetchCanvas") && (
        <div className="justify-center items-center w-full h-screen">
          <LoadingSpinner size={90} />
        </div>
      )}

      {state.matches("displayCanvases") && (
        <div
          className={`
      flex items-center justify-center flex-col
      max-w-[60%] h-auto w-full mt-24
      p-8 designer-glass designer-picker rounded-3xl`}
        >
          {/* Select Canvas Title */}
          <div className="flex items-center w-full justify-between pr-8 max-h-[50px]">
            <Header category="Workflow Designer" title="Select Canvas" />
            <button
              type="button"
              style={{
                backgroundColor: mainColor,
                color: "white",
                borderRadius: "10px",
              }}
              className="text-44 p-3 w-24 hover:drop-shadow-lg mr-5"
              onClick={() => {
                send({
                  type: "CREATE_CANVAS",
                });
              }}
            >
              Create
            </button>
          </div>
          <div className="m-4 w-full border-solid border-gray-200 border-0.1" />

          {state.context.canvasesFetchedFromDB.length === 0 && (
            <EmptyList title="No canvases yet. Create a new canvas." />
          )}

          {/* List of Canvases that you can select */}
          <div className="flex justify-center items-center flex-col w-full">
            {state.context.canvasesFetchedFromDB.map((canvas, index) => {
              return (
                <div
                  className="flex items-center justify-between pl-2 pr-2 border-solid border-gray-200 border-0.1 rounded-2xl h-[60px] w-full cursor-pointer"
                  key={index}
                >
                  <div className="flex">
                    <p className="mr-2">{canvas.name}</p>
                    <p className="text-sm text-gray-400">v{canvas.version}</p>
                  </div>
                  <div className="flex">
                    <button
                      className="designer-picker-row-action border-e mr-2 px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 focus:relative w-[100px] border-0.1 rounded-2xl flex justify-between items-center"
                      title="Select Canvas"
                      onClick={() => {
                        send({ type: "SELECT_CANVAS", value: canvas.name });
                      }}
                    >
                      <p>Select</p>
                      <MdModeEdit />
                    </button>
                    <button
                      type="button"
                      className="designer-picker-row-action border-e mr-2 px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 focus:relative w-[100px] border-0.1 rounded-2xl flex justify-between items-center"
                      title="Fork Canvas"
                      onClick={() => send({ type: "FORK_CANVAS", value: canvas })}
                    >
                      <p>Fork</p>
                      <RiNodeTree />
                    </button>
                    <button
                      className="designer-picker-row-action border-e px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 focus:relative w-[100px] border-0.1 rounded-2xl flex justify-between items-center"
                      title="Delete Canvas"
                      onClick={() => {
                        send({ type: "DELETE_CANVAS", value: canvas.name });
                      }}
                    >
                      <p>Delete</p>
                      <MdOutlineDeleteForever />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
