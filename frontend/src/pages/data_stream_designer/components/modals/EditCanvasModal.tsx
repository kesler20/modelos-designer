import { IoIosArrowForward } from "react-icons/io";
import BasicModal from "../../../../components/modals/BasicModal";
import { ReactFlowCanvas } from "@modelOS/schema";
import React from "react";
import { FaArrowUpRightFromSquare } from "react-icons/fa6";
import { MdOutlineDeleteForever } from "react-icons/md";

function EditCanvasComponent(props: {
  canvas: ReactFlowCanvas;
  onSubmit: (currentCanvas: ReactFlowCanvas) => void;
  onDeleteButtonClicked: (currentCanvas: ReactFlowCanvas) => void;
}) {
  const [currentCanvas, setCurrentCanvas] = React.useState(props.canvas);


  return (
    <div
      className="
    flex items-center justify-center
    w-[400px] max-w-[95vw] max-h-[90vh] overflow-y-auto min-h-[600px]
    border-0.1 border-gray-200
    bg-white
    rounded-2xl shadow-xl"
    >
      <svg
        className="w-[100px] h-[100px] absolute top-[-7px] left-[-15px]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle cx="25" cy="25" r="5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="50" cy="25" r="10" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="75" cy="25" r="15" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="37.5" cy="50" r="7.5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="62.5" cy="50" r="12.5" fill="rgba(200, 200, 200,0.4)" />
        <circle cx="50" cy="75" r="10" fill="rgba(200, 200, 200,0.4)" />
      </svg>

      <form onSubmit={event => event.preventDefault()} className="flex items-center justify-center flex-col h-full">
        {/* Change the name of the canvas */}
        <div className="mt-14">
          <div className="flex w-full justify-start items-center text-gray-500">
            <div
              className="
              flex justify-center items-center
              w-[38px] h-[38px]
              bg-gray-600
              rounded-full text-gray-200
              ml-2 mr-6
            "
            >
              <IoIosArrowForward size={20} />
            </div>
            <p>Canvas Name ?</p>
          </div>
          <input
            className={`
            text-center
            bg-transparent
            text-black
            ml-2`}
            style={{
              border: "none",
              outline: "none",
              borderBottom: "1px solid rgb(193, 197, 204)",
            }}
            title="canvas-name"
            type="text"
            required
            value={currentCanvas.name}
            placeholder={currentCanvas.name}
            onChange={(e) => {
              console.log(e.target.value);
              setCurrentCanvas((prevCanvas: ReactFlowCanvas) => ({
                ...prevCanvas,
                name: e.target.value,
              }));
            }}
          />
        </div>

        {/* Configure the generated orchestration entrypoint */}
        <div className="mt-14">
          <div className="flex w-full justify-start items-center text-gray-500">
            <div
              className="
              flex justify-center items-center
              w-[38px] h-[38px]
              bg-gray-600
              rounded-full text-gray-200
              ml-2 mr-6
            "
            >
              <IoIosArrowForward size={20} />
            </div>
            <p>Workflow script</p>
          </div>
          <input
            className={`
            text-center
            bg-transparent
            text-black
            ml-2`}
            style={{
              border: "none",
              outline: "none",
              borderBottom: "1px solid rgb(193, 197, 204)",
            }}
            title="workflow-script"
            type="text"
            value={currentCanvas.workflow_script ?? ""}
            placeholder={`generated/workflows/${currentCanvas.workflow_id ?? "workflow-id"}.py:execute`}
            onChange={(e) => {
              setCurrentCanvas(previous => ({ ...previous, workflow_script: e.target.value || undefined }));
            }}
          />
        </div>
        <span className="flex justify-start w-[70%] pt-4">
          <p className="text-xs text-gray-400">Relative to .modelos, ending in .py:execute</p>
        </span>

        <button type="button"
          className="modal__card__btn--create mt-12 w-[180px] h-[50px] mb-8"
          onClick={() => props.onSubmit(currentCanvas)}
        >
          <p className="mr-2">Edit Canvas</p>
          <FaArrowUpRightFromSquare size={"13"} />
        </button>

        <button type="button"
          className="modal__card__btn--delete w-[180px] h-[50px] mb-8"
          onClick={() => props.onDeleteButtonClicked(currentCanvas)}
        >
          <p className="mr-2">Delete Card</p>
          <MdOutlineDeleteForever size={"23"} />
        </button>
      </form>
    </div>
  );
}

export default function EditCanvasModal(props: {
  open: boolean;
  currentCanvas: ReactFlowCanvas;
  onSubmit: (currentCanvas: ReactFlowCanvas) => void;
  onDeleteButtonClicked: (currentCanvas: ReactFlowCanvas) => void;
  onClose: () => void;
}) {
  return (
    <BasicModal
      palette="original"
      open={props.open}
      customModal={
        <EditCanvasComponent
          onDeleteButtonClicked={props.onDeleteButtonClicked}
          canvas={props.currentCanvas}
          onSubmit={props.onSubmit}
        />
      }
      handleClose={props.onClose}
    />
  );
}
