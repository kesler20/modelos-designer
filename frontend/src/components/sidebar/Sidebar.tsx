import * as React from "react";
import { LuDatabase, LuKeyboard, LuSearchCheck, LuTextSearch } from "react-icons/lu";
import { useNavigate } from "react-router-dom";
import { lastSchemaView } from "../../pages/sql_schema/schemaNavigation";
import { RiNodeTree } from "react-icons/ri";
import { MdDashboardCustomize } from "react-icons/md";
import { FaPlayCircle } from "react-icons/fa";
import SolidHorizontalLine from "../divider/SolidHorizontalLineDivider";

// ============================================================ //
//                                                              //
//   SIDEBAR
//                                                              //
//   Renders the planet icon, workflow and library controls.     //
//   The workflow page supplies state and handles emitted events.
//                                                              //
// ============================================================ //

function SideBarIcon(props: {
  icon: React.ReactNode;
  tooltip: string;
  active?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  onEventClick: () => void;
}) {
  return <button type="button" aria-label={props.tooltip} title={props.tooltip}
    className={`${props.active ? "sidebar-icon-focused" : "sidebar-icon"} group`}
    aria-expanded={props.expanded} disabled={props.disabled} onClick={props.onEventClick}>
    {props.icon}
    <span className="sidebar-tooltip group-hover:scale-100">{props.tooltip}</span>
  </button>;
}

export default function Sidebar(props: {
  page: "schema";
  onEventExit: () => void;
  libraryOpen?: boolean;
  disabled?: boolean;
  onEventToggleLibrary?: () => void;
  onEventSearch?: () => void;
  onEventShortcuts: () => void;
} | {
  page?: "workflow";
  libraryOpen: boolean;
  disabled?: boolean;
  onEventToggleLibrary: () => void;
  onEventSearch: () => void;
  onEventShortcuts: () => void;
} | {
  page: "home" | "apps";
  libraryOpen?: never;
  disabled?: never;
  onEventToggleLibrary?: never;
  onEventSearch?: never;
  onEventShortcuts?: never;
}) {
  const navigate = useNavigate();
  const schema = props.page === "schema";
  const workflow = !props.page || props.page === "workflow";
  return <aside className="workflow-sidebar h-full w-16 flex flex-col bg-white text-gray-700 shadow border-r border-gray-200" aria-label="modelOS tools">
    <img className="workflow-brand-icon" src="/Logo.ico" alt="modelOS" />
    <div className="workflow-sidebar-controls">
    <SideBarIcon tooltip="Home" icon={<MdDashboardCustomize size={20} />} active={props.page === "home"}
      onEventClick={() => navigate("/")} />
    <SideBarIcon tooltip="App Builder" icon={<FaPlayCircle size={20} />} active={props.page === "apps"}
      onEventClick={() => navigate("/apps")} />
    <SideBarIcon tooltip="Workflow Designer" icon={<RiNodeTree size={20} />} active={workflow}
      expanded={workflow ? props.libraryOpen : undefined} disabled={workflow && props.disabled}
      onEventClick={props.page === "schema" ? props.onEventExit : props.onEventToggleLibrary ?? (() => navigate("/dsd"))} />
    <SideBarIcon tooltip="SQL Schema Designer" icon={<LuDatabase size={20} />} active={schema}
      onEventClick={() => { if (!schema) navigate(lastSchemaView()); }} />
    <SolidHorizontalLine />
    {props.onEventToggleLibrary && <SideBarIcon tooltip={schema ? "Schema library" : "Node library"} icon={<LuTextSearch size={20} />} active={props.libraryOpen}
      expanded={props.libraryOpen} disabled={props.disabled} onEventClick={props.onEventToggleLibrary} />
    }
    {props.onEventSearch && <SideBarIcon tooltip={schema ? "Search schemas" : "Search custom nodes"} icon={<LuSearchCheck size={20} />}
      disabled={props.disabled} onEventClick={props.onEventSearch} />}
    </div>
    {props.onEventShortcuts && <div className="mt-auto pb-4">
      <SideBarIcon tooltip="Keyboard shortcuts" icon={<LuKeyboard size={20} />}
        onEventClick={props.onEventShortcuts} />
    </div>}
  </aside>;
}
