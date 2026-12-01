import { IoIosArrowForward } from "react-icons/io";
import React from "react";
import { FaMinus, FaPlus } from "react-icons/fa";
import { FaArrowUpRightFromSquare } from "react-icons/fa6";
import BasicModal from "./BasicModal";
import toastFactory, { MessageSeverity } from "../alerts/ToastMessage";

export type CollectionSelectionModalConfigs = {
  modalOpen: boolean;
  selectedCollections: string[];
  selectedItemName: string;
};

/**
 *
 * @param props - collections: Array of existing collections to select from or create new collection of those items.
 *                onSubmit: Callback function to handle the selected items and collections.
 * @returns A modal component for selecting items and collections (existing/new) of those items.
 *
 * This component allows users to select items from various categories and choose collections to save them into.
 * It has two steps: first selecting items, then selecting collections or creating a new one.
 */
function CollectionSelectionModalComponent(props: {
  collections: string[];
  onSubmit: () => void;
  defaultConfigs: CollectionSelectionModalConfigs;
  canSubmit: (cfg: CollectionSelectionModalConfigs) => boolean;
  onUpdateSelection: (cfg: CollectionSelectionModalConfigs) => void;
}) {
  const [cfg, setCfg] = React.useState<CollectionSelectionModalConfigs>(
    props.defaultConfigs
  );

  React.useEffect(() => {
    props.onUpdateSelection(cfg);
  }, [cfg]);

  return (
    <div
      className={`
    flex items-center justify-center
    p-8
    border-0.1 border-gray-200
    bg-white
    rounded-2xl shadow-xl`}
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

      <form className="flex items-center justify-center flex-col h-full">
        <div className="mt-14">
          <div className="flex w-full justify-start items-center text-gray-500">
            <div
              className={`
              flex justify-center items-center
              w-[38px] h-[38px]
              bg-gray-600
              rounded-full text-gray-200
              ml-2 mr-6`}
            >
              <IoIosArrowForward size={20} />
            </div>
            <p>Enter Plot Name ?</p>
          </div>
          <input
            className="
            text-center
            bg-transparent
            text-black
            ml-2"
            style={{
              border: "none",
              outline: "none",
              borderBottom: "1px solid rgb(193, 197, 204)",
            }}
            title="write-topic"
            type="text"
            placeholder={"Dashboard Name"}
            onChange={(e) => {
              setCfg((prev) => ({
                ...prev,
                selectedItemName: e.target.value,
              }));
            }}
          />
        </div>

        {/* Create Dashboard Input */}
        <div className="mt-14">
          <div className="flex w-full justify-start items-center text-gray-500">
            <div
              className={`
              flex justify-center items-center
              w-[38px] h-[38px]
              bg-gray-600
              rounded-full text-gray-200
              ml-2 mr-6`}
            >
              <IoIosArrowForward size={20} />
            </div>
            <p>Create Dashboard ?</p>
          </div>
          <input
            className="
            text-center
            bg-transparent
            text-black
            ml-2"
            style={{
              border: "none",
              outline: "none",
              borderBottom: "1px solid rgb(193, 197, 204)",
            }}
            title="write-topic"
            type="text"
            placeholder={"Dashboard Name"}
            onChange={(e) => {
              setCfg((prev) => ({
                ...prev,
                selectedCollections: [...prev.selectedCollections, e.target.value],
              }));
            }}
          />
        </div>

        <div className="mt-8 flex flex-col items-center justify-start mb-2">
          <div className="flex flex-col w-full items-center justify-center m-2">
            {props.collections.map((collection, index) => {
              return (
                <div className="flex w-full items-center justify-start m-2">
                  {cfg.selectedCollections.includes(collection) ? (
                    <div
                      className={`
                    flex justify-center items-center
                    w-[38px] h-[38px]
                    bg-green-600 hover:bg-red-600
                    rounded-full text-gray-200
                    ml-2 mr-6 cursor-pointer`}
                      key={index}
                      onClick={() => {
                        setCfg((prev) => ({
                          ...prev,
                          selectedCollections: prev.selectedCollections.filter(
                            (col) => col !== collection
                          ),
                        }));
                      }}
                    >
                      <FaMinus size={15} />
                    </div>
                  ) : (
                    <div
                      className={`
                    flex justify-center items-center
                    w-[38px] h-[38px]
                    bg-gray-600 hover:bg-gray-400
                    rounded-full text-gray-200
                    ml-2 mr-6 cursor-pointer`}
                      key={index}
                      onClick={() => {
                        setCfg((prev) => ({
                          ...prev,
                          selectedCollections: [
                            ...prev.selectedCollections,
                            collection,
                          ],
                        }));
                      }}
                    >
                      <FaPlus size={15} />
                    </div>
                  )}
                  <p>{collection}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex min-w-[300px] w-full items-center justify-center">
          <button
            className={`${
              props.canSubmit(cfg)
                ? "modal__card__btn--create"
                : "modal__card__btn--disable"
            } w-[180px] h-[50px]`}
            onClick={(e) => {
              e.preventDefault();
              if (props.canSubmit(cfg)) {
                props.onSubmit();
              } else {
                toastFactory(
                  "Please ensure a dashboard name is selected and you entered a name",
                  MessageSeverity.WARNING
                );
              }
            }}
          >
            <p className="mr-2">Apply</p>
            <FaArrowUpRightFromSquare size={"13"} />
          </button>
        </div>
      </form>
    </div>
  );
}

export default function CollectionSelectionModal(props: {
  open: boolean;
  collections: string[];
  onSubmit: () => void;
  onClose: () => void;
  defaultConfigs: CollectionSelectionModalConfigs;
  onUpdateSelection: (cfg: CollectionSelectionModalConfigs) => void;
  canSubmit: (cfg: CollectionSelectionModalConfigs) => boolean;
}) {
  return (
    <BasicModal
      open={props.open}
      customModal={
        <CollectionSelectionModalComponent
          collections={props.collections}
          onSubmit={props.onSubmit}
          defaultConfigs={props.defaultConfigs}
          canSubmit={props.canSubmit}
          onUpdateSelection={props.onUpdateSelection}
        />
      }
      handleClose={props.onClose}
    />
  );
}
