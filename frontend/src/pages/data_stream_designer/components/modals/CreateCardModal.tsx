import { IoIosArrowForward } from "react-icons/io";
import { FaArrowUpRightFromSquare } from "react-icons/fa6";
import BasicModal from "../../../../components/modals/BasicModal";
import React, { useEffect, useState } from "react";
import { CardDetail, NodeConfigInput } from "@modelOS/types";
import { ReactFlowCanvas } from "@modelOS/schema";
import { NodeConfig, NodeConfigSchema } from "@modelOS/entities";
import SmallFileUploadCard from "../../../../components/file_upload/SmallFileUploadCard";
import toastFactory, {
  MessageSeverity,
} from "../../../../components/alerts/ToastMessage";
import { generateRandomId, safeParseIO } from "@modelOS/utils";
import DatabaseInterface from "@modelOS/models/DatabaseInterface";
import * as dto from "@modelOS/dtos";

//------------------//
//                  //
//    COMPONENTS    //
//                  //
//------------------//

function CardButton(props: {
  buttonType: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onDivClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  if (props.buttonType === "Create Card") {
    return (
      <button
        className="modal__card__btn--create mt-12 w-[180px] h-[50px] mb-8"
        onClick={props.onClick}
      >
        <p className="mr-2">{props.buttonType}</p>
        <FaArrowUpRightFromSquare size={"13"} />
      </button>
    );
  } else if (props.buttonType === "Edit Card") {
    return (
      <button
        className="modal__card__btn--create mt-12 w-[180px] h-[50px] mb-8"
        onClick={props.onClick}
      >
        <p className="mr-2">{props.buttonType}</p>
        <FaArrowUpRightFromSquare size={"13"} />
      </button>
    );
  } else if (props.buttonType === "Disabled") {
    return (
      <button className="modal__card__btn--disable w-[180px] h-[50px] mb-8">
        <p className="mr-2">Create Card</p>
        <FaArrowUpRightFromSquare size={"13"} />
      </button>
    );
  } else if (props.buttonType === "Add Stream") {
    return (
      <div
        onClick={props.onDivClick}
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
    );
  } else {
    return null;
  }
}

function SectionTitle(props: { title: string }) {
  return (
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
      <p>{props.title}</p>
    </div>
  );
}

function SVGBackground() {
  return (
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
  );
}

function CardContainer(props: {
  containerForm: React.ReactNode;
  onSubmitButtonClicked: any;
}) {
  return (
    <div
      className="
    flex items-center justify-center
    w-[350px] max-w-[calc(100vw-32px)] min-h-[450px] max-h-[calc(100dvh-32px)] overflow-y-auto
    border-0.1 border-gray-200
    bg-white
    rounded-2xl shadow-xl"
    >
      <SVGBackground />
      <form
        className="flex items-center justify-center flex-col h-full"
        onSubmit={(e) => e.preventDefault()}
      >
        {props.containerForm}
      </form>
    </div>
  );
}

//------------------//
//                  //
//    MAIN CODE     //
//                  //
//------------------//

function CreateCard(props: {
  node_type: CardDetail;
  onSubmit: (card: NodeConfig) => void;
  canvas: ReactFlowCanvas;
  updateCanvas: React.Dispatch<React.SetStateAction<ReactFlowCanvas>>;
}) {
  const [card, setCard] = useState<NodeConfigInput>({
    id: generateRandomId(15),
    name: `New Node ${new Date().toISOString()}`,
    src: "",
    node_type: props.node_type,
    switched_on: true,
  });
  const [canvas, setCanvas] = useState<ReactFlowCanvas>(props.canvas);
  const db = React.useMemo(() => new DatabaseInterface(), []);

  useEffect(() => {
    setCanvas(canvas);
  }, [props.canvas]);

  return (
    <CardContainer
      onSubmitButtonClicked={props.onSubmit}
      containerForm={
        <>
          <div className="mt-14 mb-10">
            <SectionTitle title={`${props.node_type} Name ?`} />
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
              title="write-topic"
              type="text"
              placeholder={card.name}
              required
              onChange={(e) =>
                setCard((prevCard) => {
                  return {
                    ...prevCard,
                    name: e.target.value,
                  };
                })
              }
            />
          </div>

          {/* Card Body */}
          <SmallFileUploadCard
            onClick={async (file) => {
              if (file) {
                const formData = new FormData();
                formData.append("file_upload", file);
                const { result, error } = await db.CREATE<
                  FormData,
                  dto.CreateNodeResponse
                >("node", formData);
                if (result) {
                  setCard((prevCard) => ({ ...prevCard, ...result.new_node }));
                } else {
                  console.log("Error creating node from file:", error);
                  toastFactory(
                    "Failed to create node from file",
                    MessageSeverity.ERROR,
                  );
                }
              } else {
                toastFactory("No file selected", MessageSeverity.WARNING);
              }
            }}
          />

          {/* Submit Button */}
          <CardButton
            buttonType="Create Card"
            onClick={() => {
              props.onSubmit(
                safeParseIO<any, NodeConfig>(NodeConfigSchema, JSON.stringify(card)),
              );
            }}
          />
        </>
      }
    />
  );
}

// ------------------------------ //
//                                //
//       MODAL COMPONENT          //
//                                //
// ------------------------------ //

export default function CreateCardModal(props: {
  onSubmit: (card: NodeConfig) => void;
  open: boolean;
  node_type: CardDetail;
  onClose: () => void;
  currentCanvas: ReactFlowCanvas;
  updateCanvas: React.Dispatch<React.SetStateAction<ReactFlowCanvas>>;
}) {
  return (
    <BasicModal
      palette="original"
      open={props.open}
      customModal={
        <CreateCard
          onSubmit={props.onSubmit}
          node_type={props.node_type}
          canvas={props.currentCanvas}
          updateCanvas={props.updateCanvas}
        />
      }
      handleClose={props.onClose}
    />
  );
}
