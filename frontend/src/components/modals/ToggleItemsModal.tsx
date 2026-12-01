import "./SelectCardModal.css";
import { useState } from "react";
import { CSSTransition } from "react-transition-group";
import { FaArrowLeft, FaArrowRight, FaCog, FaMinus, FaPlus } from "react-icons/fa";
import { IoIosArrowForward } from "react-icons/io";

export type ToggleItemType = {
  itemDisplayName: string;
  itemID: string;
  addSideEffect: any;
  removeSideEffect: any;
};

export type ToggleMenuCategory = {
  icon: JSX.Element;
  categoryDisplayName: string;
  menuItems: ToggleItemType[];
};

export default function ToggleItemsModal(props: {
  open: boolean;
  onClose: any;
  menuCategories: ToggleMenuCategory[];
  selectedItems: string[];
}) {
  const [isDropdownOpen, setIsDropdownOpen] = useState("main");

  function DropdownItem(props: any) {
    return (
      <a
        href="#"
        className="menu-item  hover:bg-gray-300"
        onClick={() => props.goToMenu && setIsDropdownOpen(props.goToMenu)}
      >
        <span className="icon-button">{props.leftIcon}</span>
        {props.children}
        <span className="icon-right">{props.rightIcon}</span>
      </a>
    );
  }

  return (
    props.open && (
      <div className="dropdown border-0.1 border-gray-200 shadow-md h-auto">
        <CSSTransition
          in={isDropdownOpen === "main"}
          timeout={500}
          classNames="menu-primary"
          unmountOnExit
        >
          <div className="menu">
            {props.menuCategories.map((category, index) => {
              return (
                <DropdownItem
                  key={index}
                  leftIcon={category.icon}
                  rightIcon={
                    <div className="h-8 w-8 flex items-center justify-center rounded-full border-0.1 border-gray-500">
                      <FaArrowRight />
                    </div>
                  }
                  goToMenu={category.categoryDisplayName}
                >
                  {category.categoryDisplayName}
                </DropdownItem>
              );
            })}
          </div>
        </CSSTransition>
        {props.menuCategories.map((category, index) => {
          return (
            <CSSTransition
              in={isDropdownOpen === category.categoryDisplayName}
              key={index}
              timeout={500}
              classNames="menu-secondary"
              unmountOnExit
            >
              <div className="menu">
                <DropdownItem
                  goToMenu="main"
                  leftIcon={<FaCog />}
                  rightIcon={
                    <div className="h-8 w-8 flex items-center justify-center rounded-full border-0.1 border-gray-500">
                      <FaArrowLeft />
                    </div>
                  }
                >
                  <h2>Main Menu in </h2>
                </DropdownItem>
                {category.menuItems.map((menuItem: ToggleItemType) => {
                  return (
                    <DropdownItem
                      leftIcon={<IoIosArrowForward />}
                      rightIcon={
                        props.selectedItems.includes(menuItem.itemID) ? (
                          <div
                            onClick={() => menuItem.removeSideEffect()}
                            className="h-8 w-8 flex items-center justify-center rounded-full border-0.1 border-gray-500"
                          >
                            <FaMinus />
                          </div>
                        ) : (
                          <div
                            onClick={() => menuItem.addSideEffect()}
                            className="h-8 w-8 flex items-center justify-center rounded-full border-0.1 border-gray-500"
                          >
                            <FaPlus />
                          </div>
                        )
                      }
                    >
                      {menuItem.itemDisplayName}
                    </DropdownItem>
                  );
                })}
              </div>
            </CSSTransition>
          );
        })}
      </div>
    )
  );
}
