import { IoIosArrowForward } from "react-icons/io";
import React from "react";
import { FaMinus, FaPlus } from "react-icons/fa";
import { FaArrowUpRightFromSquare } from "react-icons/fa6";
import BasicModal from "./BasicModal";

/**
 *
 * @param props - itemCategories: Array of item categories with their respective items.
 *                collections: Array of existing collections to select from or create new collection of those items.
 *                onSubmit: Callback function to handle the selected items and collections.
 * @returns A modal component for selecting items from categories and collections.
 *
 * This component allows users to select items from various categories and choose collections to save them into.
 * It has two steps: first selecting items, then selecting collections or creating a new one.
 */
function ItemsCollectionSelectionModalComponent(props: {
  itemCategories: {
    name: string;
    items: string[];
  }[];
  onSubmit: (selectedItems: { items: string; category: string }[]) => void;
  header: string;
}) {
  const [selectedItems, setSelectedItems] = React.useState<
    { items: string; category: string }[]
  >([]);
  const [isValid, setIsValid] = React.useState<boolean>(false);

  React.useEffect(() => {
    if (selectedItems.length > 0) {
      setIsValid(true);
    }
  }, [selectedItems]);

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
            <p>{props.header}</p>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center justify-start mb-2 overflow-scroll">
          {props.itemCategories
            .filter((itemCategory) => itemCategory.items.length > 0)
            .map((category) => {
              return (
                <>
                  <div className="flex w-full justify-start items-center text-gray-500">
                    <div
                      className={`
                  flex justify-center items-center
                  w-[38px] h-[38px]
                  bg-gray-600
                  rounded-full text-gray-200
                  ml-2 mr-6
                `}
                    >
                      <IoIosArrowForward size={20} />
                    </div>
                    <p>{category.name} ?</p>
                  </div>
                  <div className="flex flex-col w-full items-center justify-center m-2">
                    {category.items.map((item, index) => {
                      return (
                        <div className="flex w-full items-center justify-start m-2">
                          {selectedItems.some(
                            (selectedItem) => selectedItem.items === item
                          ) ? (
                            <div
                              className={`
                    flex justify-center items-center
                    w-[38px] h-[38px]
                    bg-green-600 hover:bg-red-600
                    rounded-full text-gray-200
                    ml-2 mr-6 cursor-pointer`}
                              key={index}
                              onClick={() => {
                                setSelectedItems((prev) =>
                                  prev.filter(
                                    (selectedItem) => selectedItem.items !== item
                                  )
                                );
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
                                setSelectedItems((prev) => [
                                  ...prev,
                                  { items: item, category: category.name },
                                ]);
                              }}
                            >
                              <FaPlus size={15} />
                            </div>
                          )}
                          <p>{item}</p>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })}
        </div>

        <div className="flex min-w-[300px] w-full items-center justify-center">
          <button
            className={`${
              isValid ? "modal__card__btn--create" : "modal__card__btn--disable"
            } w-[180px] h-[50px]`}
            onClick={(e) => {
              e.preventDefault();
              if (isValid) {
                props.onSubmit(selectedItems);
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

export default function ItemsCollectionSelectionModal(props: {
  open: boolean;
  itemCategories: {
    name: string;
    items: string[];
  }[];
  onSubmit: (selectedItems: { items: string; category: string }[]) => void;
  onClose: () => void;
  header: string;
}) {
  return (
    <BasicModal
      open={props.open}
      customModal={
        <ItemsCollectionSelectionModalComponent
          itemCategories={props.itemCategories}
          onSubmit={props.onSubmit}
          header={props.header}
        />
      }
      handleClose={props.onClose}
    />
  );
}
