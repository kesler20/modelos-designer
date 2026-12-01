import * as React from "react";
import Modal from "@mui/material/Modal";
import { CSSTransition } from "react-transition-group";
import { FaArrowLeft, FaArrowRight, FaCog } from "react-icons/fa";
import "../../../../components/modals/ModalPalette.css";

// ============================================================ //
//                                                              //
//   DSD MENU PRIMITIVES                                         //
//                                                              //
//   Frame, rows and transitions extracted from the DSD modal.   //
//   Both workflow menus emit selection events to the page.     //
//                                                              //
// ============================================================ //

export function DsdCircle(props: { children: React.ReactNode }) {
  return <div className="h-8 w-8 flex items-center justify-center rounded-full border-0.1 border-gray-500">
    {props.children}
  </div>;
}

export function DsdMenuFrame(props: {
  width?: number;
  open: boolean;
  title: string;
  onEventClose: () => void;
  children: React.ReactNode;
}) {
  const titleId = React.useId();
  return <Modal open={props.open} onClose={props.onEventClose}>
    <section className="workflow-modal dsd-ui dsd-menu" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={props.width ? { width: `min(${props.width}px, calc(100vw - 32px))` } : undefined}>
      <h2 id={titleId} className="dsd-visually-hidden">{props.title}</h2>
      <div className="dropdown border-0.1 border-gray-200 shadow-md h-auto">
        {props.children}
      </div>
    </section>
  </Modal>;
}

export function DsdMenuRow(props: {
  ariaLabel?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  children: React.ReactNode;
  onEventSelect: () => void;
}) {
  return <button type="button" aria-label={props.ariaLabel} className="menu-item hover:bg-gray-300" onClick={props.onEventSelect}>
    <span className="icon-button" aria-hidden="true">{props.leftIcon}</span>
    {props.children}
    <span className="icon-right" aria-hidden="true">{props.rightIcon ?? <DsdCircle><FaArrowRight /></DsdCircle>}</span>
  </button>;
}

export function DsdMenuPanel(props: { active: boolean; primary?: boolean; children: React.ReactNode }) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const panel = panelRef.current;
    panel?.toggleAttribute("inert", !props.active);
    if (props.active) panel?.querySelector<HTMLElement>("input, button")?.focus();
  }, [props.active]);
  return <CSSTransition nodeRef={panelRef} in={props.active} timeout={500}
    classNames={props.primary ? "menu-primary" : "menu-secondary"} unmountOnExit>
    <div ref={panelRef} className="menu" aria-hidden={!props.active}>{props.children}</div>
  </CSSTransition>;
}

export function DsdBackRow(props: { onEventBack: () => void; label?: string }) {
  return <DsdMenuRow leftIcon={<FaCog />} rightIcon={<DsdCircle><FaArrowLeft /></DsdCircle>}
    onEventSelect={props.onEventBack}><h2>{props.label ?? "Main Menu"}</h2></DsdMenuRow>;
}
