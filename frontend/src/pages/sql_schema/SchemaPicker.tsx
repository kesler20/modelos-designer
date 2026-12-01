import { LuArrowLeft, LuGitFork } from "react-icons/lu";
import { MdModeEdit, MdOutlineDeleteForever } from "react-icons/md";
import type { SchemaDesignSummary } from "../../../../shared/relational.types";
import Header from "../../components/header/Header";

// ============================================================ //
//                                                              //
//   SCHEMA PICKER                                              //
//                                                              //
//   Lists saved schemas in the workflow canvas picker layout.  //
//   The schema page owns catalogue loading and mutations.      //
//                                                              //
// ============================================================ //

const actionClass = "designer-picker-row-action inline-flex items-center justify-between gap-2 rounded-2xl border-e px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 disabled:opacity-50";

export default function SchemaPicker(props: {
  schemas: SchemaDesignSummary[];
  busy?: boolean;
  onEventCreate: () => void;
  onEventBack: () => void;
  onEventSelect: (id: string) => void;
  onEventFork: (id: string) => void;
  onEventDelete: (id: string) => void;
}) {
  return <div className="flex h-full min-h-0 w-full items-start justify-center overflow-y-auto bg-main-bg px-5 py-16">
    <section className="designer-glass designer-picker w-full max-w-[1120px] rounded-3xl p-7 sm:p-8" aria-label="Select schema">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button type="button" aria-label="Back to schema canvas" title="Back to schema canvas"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-gray-200 text-gray-500 hover:bg-gray-100"
            onClick={props.onEventBack}><LuArrowLeft /></button>
          <Header category="Schema Designer" title="Select Schema" />
        </div>
        <button type="button" disabled={props.busy} onClick={props.onEventCreate}
          className="rounded-lg bg-[var(--tertiary-color)] px-6 py-3 text-sm text-white hover:drop-shadow-lg disabled:opacity-50">Create</button>
      </div>
      <div className="my-4 border-t border-gray-100" />
      {props.busy && !props.schemas.length ? <p role="status" className="p-2 text-sm text-gray-500">Loading schemas…</p>
        : !props.schemas.length && <p className="p-2 text-sm text-gray-500">No saved schemas</p>}
      <ul>
        {props.schemas.map(schema => <li key={schema.id}
          className="flex min-h-[54px] flex-wrap items-center justify-between gap-3 px-2 py-2">
          <div className="min-w-0">
            <p className="break-words text-sm">{schema.name}</p>
            {schema.namespace && <p className="break-words text-xs text-gray-500">/{schema.namespace}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className={actionClass} type="button" aria-label={`Select ${schema.name}`} disabled={props.busy}
              onClick={() => props.onEventSelect(schema.id)}>Select <MdModeEdit /></button>
            <button className={actionClass} type="button" aria-label={`Fork ${schema.name}`} disabled={props.busy}
              onClick={() => props.onEventFork(schema.id)}>Fork <LuGitFork /></button>
            <button className={actionClass} type="button" aria-label={`Delete ${schema.name}`} disabled={props.busy}
              onClick={() => props.onEventDelete(schema.id)}>Delete <MdOutlineDeleteForever /></button>
          </div>
        </li>)}
      </ul>
    </section>
  </div>;
}
