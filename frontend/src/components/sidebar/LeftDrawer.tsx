import * as React from "react";
import { AiOutlineArrowLeft } from "react-icons/ai";
import { FiArrowRight, FiFolder, FiPlus } from "react-icons/fi";
import { LuWrench } from "react-icons/lu";
import { FaDatabase } from "react-icons/fa";
import { TbMathFunction, TbPlugConnected } from "react-icons/tb";
import { RxContainer } from "react-icons/rx";
import { NodeConfig } from "@modelOS/entities";
import { NamespaceFolder } from "../../pages/data_stream_designer/namespaceTree";

// ============================================================ //
//                                                              //
//   LEFT DRAWER
//                                                              //
//   Renders copied DSD folder columns beside their parents.
//   The workflow page owns folder paths and handles selections.
//                                                              //
// ============================================================ //

const folderIcons: Record<string, React.ReactNode> = {
  connectors: <TbPlugConnected size={20} />,
  "data-sets": <FaDatabase size={20} />,
  "transformation-nodes": <TbMathFunction size={20} />,
  utilities: <LuWrench size={20} />,
  packages: <RxContainer size={20} />,
};

type LibraryEntry = Pick<NodeConfig, "id" | "name" | "namespace"> & Partial<Pick<NodeConfig, "node_type">>;

function Drawer<Entry extends LibraryEntry>(props: {
  folder: NamespaceFolder<Entry>;
  index: number;
  utilitiesFile?: string;
  mode?: "schemas";
  onEventOpenFolder: (path: string) => void;
  onEventCloseFolder: (index: number) => void;
  onEventSelectNode: (node: Entry) => void;
}) {
  return <section className="dsd-drawer-column" aria-label={props.folder.namespace === undefined ? "Root folder" : `${props.folder.name} folder`}>
    <header>
      <div className="dsd-drawer-parent-control">
        <button className="dsd-drawer-back dsd-slide-in-left-fade-in-fast" type="button" aria-label={props.index ? `Back from ${props.folder.name}` : "Close library"}
          onClick={() => props.onEventCloseFolder(props.index)}><AiOutlineArrowLeft className="dsd-rotate-arrow" size={20} /></button>
      </div>
      <h2>{props.folder.name}</h2>
    </header>
    <p className="dsd-location">{props.folder.namespace ? `/${props.folder.namespace}` : "/"}</p>
    {props.folder.folders.map(folder => <button className="dsd-folder-row dsd-slide-in-left-fade-in-fast" type="button" key={folder.path}
      onClick={() => props.onEventOpenFolder(folder.path)}><span className="dsd-folder-label">{folder.name}</span>{(!props.mode && folderIcons[folder.path]) || <FiFolder />}</button>)}
    {props.folder.nodes.map(node => {
      const utility = node.node_type === "Utility";
      const location = props.mode === "schemas" ? `/${node.namespace ?? ""}`
        : utility ? props.utilitiesFile || "Utilities" : node.namespace || "/";
      return <button className="dsd-folder-row dsd-slide-in-left-fade-in-fast" type="button" key={node.id}
        onClick={() => props.onEventSelectNode(node)}>
        {utility && <LuWrench className="shrink-0" aria-hidden="true" />}
        <span className="dsd-folder-label">{node.name}<small>{location}</small></span>{props.mode === "schemas" ? <FiArrowRight className="shrink-0" /> : <FiPlus className="shrink-0" />}
      </button>;
    })}
    {!props.folder.folders.length && !props.folder.nodes.length && <p className="dsd-location">This folder is empty</p>}
  </section>;
}

export default function LeftDrawer<Entry extends LibraryEntry>(props: {
  open: boolean;
  columns: NamespaceFolder<Entry>[];
  utilitiesFile?: string;
  mode?: "schemas";
  onEventOpenFolder: (path: string) => void;
  onEventCloseFolder: (index: number) => void;
  onEventSelectNode: (node: Entry) => void;
  onEventClose: () => void;
}) {
  const drawerRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (!props.open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    drawerRef.current?.querySelector<HTMLElement>("button")?.focus();
    return () => previouslyFocused?.focus();
  }, [props.open]);
  React.useEffect(() => {
    if (!props.open) return;
    const currentColumn = drawerRef.current?.lastElementChild;
    currentColumn?.scrollIntoView({ block: "nearest", inline: "nearest" });
    currentColumn?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [props.open, props.columns]);
  React.useEffect(() => {
    if (!props.open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); props.onEventClose(); }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [props.open, props.onEventClose]);
  if (!props.open) return null;
  return <>
    <button type="button" className="dsd-drawer-backdrop" aria-label={props.mode === "schemas" ? "Dismiss schema library" : "Dismiss node library"} tabIndex={-1} onClick={props.onEventClose} />
    <nav ref={drawerRef} className="dsd-ui dsd-drawer" aria-label={props.mode === "schemas" ? "Namespaced schema library" : "Namespaced node library"} tabIndex={-1}>
      {props.columns.map((folder, index) => <Drawer key={folder.path} folder={folder} index={index}
        utilitiesFile={props.utilitiesFile} mode={props.mode}
        onEventOpenFolder={props.onEventOpenFolder} onEventCloseFolder={props.onEventCloseFolder} onEventSelectNode={props.onEventSelectNode} />)}
    </nav>
  </>;
}
