import "./SelectCardModal.css";
import * as React from "react";
import { FaArrowLeft, FaArrowRight, FaCog, FaPlus } from "react-icons/fa";
import { IoIosArrowForward } from "react-icons/io";

import { DsdMenuFrame, DsdMenuPanel, DsdMenuRow as DropdownItem } from "./DsdMenuPrimitives";

// ============================================================ //
//                                                              //
//   SELECT CARD MODAL                                          //
//                                                              //
//   Source DSD menu markup, icons and sliding submenus.         //
//   The workflow page supplies data and handles UI events.      //
//                                                              //
// ============================================================ //

type MenuItemType = {
  name: string;
  onEventSelect: () => void;
};

export type CardCategoriesType = {
  icon: React.ReactNode;
  name: string;
  menuItems: MenuItemType[];
  onEventSelect?: () => void;
}[];

export default function SelectCardModal(props: {
  open: boolean;
  title?: string;
  activeMenu: string;
  onEventMenuChange: (name: string) => void;
  onEventClose: () => void;
  cardCategories: CardCategoriesType;
}) {
  return (
    <DsdMenuFrame open={props.open} title={props.title ?? "Add element"} onEventClose={props.onEventClose}>
          <DsdMenuPanel active={props.activeMenu === "main"} primary>
              {props.cardCategories.map((category, index) => {
                return (
                  <DropdownItem
                    key={index}
                    leftIcon={category.icon}
                    rightIcon={
                      <div
                        className="
              h-8 w-8
              flex items-center justify-center
              rounded-full
              border-0.1 border-gray-500
              "
                      >
                        {category.onEventSelect ? <FaPlus /> : <FaArrowRight />}
                      </div>
                    }
                    onEventSelect={() => category.onEventSelect ? category.onEventSelect() : props.onEventMenuChange(category.name)}
                  >
                    {category.name}
                  </DropdownItem>
                );
              })}
          </DsdMenuPanel>
          {props.cardCategories.map((category, index) => {
            return (
              <DsdMenuPanel active={props.activeMenu === category.name} key={index}>
                  <DropdownItem
                    onEventSelect={() => props.onEventMenuChange("main")}
                    leftIcon={<FaCog />}
                    rightIcon={
                      <div
                        className="
              h-8 w-8
              flex items-center justify-center
              rounded-full
              border-0.1 border-gray-500
              "
                      >
                        <FaArrowLeft />
                      </div>
                    }
                  >
                    <h2>Main Menu</h2>
                  </DropdownItem>
                  {category.menuItems.map((menuItem: MenuItemType) => {
                    return (
                      <DropdownItem
                        key={menuItem.name}
                        onEventSelect={menuItem.onEventSelect}
                        leftIcon={<IoIosArrowForward />}
                        rightIcon={
                          <div
                            className="
              h-8 w-8
              flex items-center justify-center
              rounded-full
              border-0.1 border-gray-500
              "
                          >
                            <FaPlus />
                          </div>
                        }
                      >
                        {menuItem.name}
                      </DropdownItem>
                    );
                  })}
              </DsdMenuPanel>
            );
          })}
    </DsdMenuFrame>
  );
}
