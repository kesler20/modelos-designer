import { LuChevronRight } from "react-icons/lu";
import * as fields from "./StudioFields";
import * as types from "../../../../shared/relational.types.js";
import type { EditorDraft, EditorField } from "./StudioState";

// ============================================================ //
//                                                              //
//   STUDIO EDITOR                                              //
//                                                              //
//   Existing floating information card for relational fields. //
//    The page owns its draft, selection and validation. //
//   Every control emits an event without persisting state.     //
//                                                              //
// ============================================================ //

export default function StudioEditor(props: {
  draft: EditorDraft;
  document: types.SchemaDocument;
  global: boolean;
  onEventField: (field: EditorField, value: string | boolean) => void;
  onEventApply: () => void;
  onEventDelete: () => void;
  onEventClose: () => void;
  onEventAddColumn: (tableId: string) => void;
  onEventMoveColumn: (direction: -1 | 1) => void;
  onEventAddConstraint: (tableId: string, kind: types.KeyConstraint["kind"] | "foreign_key" | "check") => void;
  onEventSelectConstraint: (tableId: string, constraintId: string) => void;
  onEventAddIndex: (tableId: string) => void;
  onEventSelectIndex: (tableId: string, indexId: string) => void;
  onEventToggleKeyColumn: (columnId: string, target: boolean) => void;
  onEventMoveKeyColumn: (columnId: string, direction: -1 | 1, target: boolean) => void;
  onEventSelectCatalog: (id: string) => void;
  onEventAddCatalog: () => void;
  onEventEnumLabel: (index: number, value: string) => void;
  onEventAddEnumLabel: () => void;
  onEventDeleteEnumLabel: (index: number) => void;
}) {
  const draft = props.draft;
  const table = "tableId" in draft ? props.document.tables?.find(item => item.id === draft.tableId) : draft.kind === "table" ? props.document.tables?.find(item => item.id === draft.table.id) : undefined;
  const title = draft.kind === "table" ? draft.table.name.name : draft.kind === "column" ? draft.column.name.name : draft.kind === "constraint" ? draft.constraint.kind.replace("_", " ") : draft.kind === "index" ? "Index" : draft.kind === "enum" ? "Enum" : "Enums";
  const metadata = draft.kind === "column" ? "Field metadata" : draft.kind === "table" ? "Table metadata" : undefined;
  return <div className={"studio-fields studio-editor nodrag nopan nowheel" + (props.global ? " studio-editor-global" : metadata ? " studio-editor-metadata" : "")} role="dialog" aria-label={title}>
    {/* Editor heading */}
    <button type="button" className="studio-close-editor" aria-label="Close editor" onClick={props.onEventClose}>×</button>
    <h3 className="studio-editor-title">{title}</h3>
    {metadata && <div className="studio-metadata-heading">
      <span className="studio-metadata-badge"><LuChevronRight size={19} aria-hidden="true" /></span>
      <span>{metadata}</span>
    </div>}
    {/* Table settings and owned objects */}
    {draft.kind === "table" && <>
      <fields.TableFields table={draft.table} color={draft.color} onEventField={props.onEventField} />
        <button type="button" className="button" onClick={() => props.onEventAddColumn(draft.table.id)}>Add column</button>
        <h3>Constraints</h3>
        {(table?.constraints ?? []).map(item => <button type="button" className="button" key={item.id} onClick={() => props.onEventSelectConstraint(draft.table.id, item.id)}>{item.name?.name ?? item.kind.replace("_", " ")}</button>)}
        <div className="studio-editor-actions">{(["primary_key", "unique", "foreign_key", "check"] as const).map(kind => <button type="button" className="button" key={kind} onClick={() => props.onEventAddConstraint(draft.table.id, kind)}>Add {kind.replace("_", " ")}</button>)}</div>
        <h3>Indexes</h3>
        {(table?.indexes ?? []).map(item => <button type="button" className="button" key={item.id} onClick={() => props.onEventSelectIndex(draft.table.id, item.id)}>{item.name.name}</button>)}
        <button type="button" className="button" onClick={() => props.onEventAddIndex(draft.table.id)}>Add index</button>
    </>}
    {/* Column settings */}
    {draft.kind === "column" && <>
      <fields.ColumnFields column={draft.column} enums={props.document.enums ?? []} onEventField={props.onEventField} />
      <div className="studio-editor-actions"><button type="button" className="button" onClick={() => props.onEventMoveColumn(-1)}>Move up</button><button type="button" className="button" onClick={() => props.onEventMoveColumn(1)}>Move down</button></div>
    </>}
    {/* Constraint settings */}
    {draft.kind === "constraint" && table && <fields.ConstraintFields constraint={draft.constraint} addUnique={draft.addUnique} fixedEndpoints={draft.fromConnection || table.constraints?.some(constraint => constraint.id === draft.constraint.id)} table={table} tables={props.document.tables ?? []} namespaces={props.document.namespaces ?? []} onEventField={props.onEventField} onEventToggleColumn={props.onEventToggleKeyColumn} onEventMoveColumn={props.onEventMoveKeyColumn} />}
    {/* Index settings */}
    {draft.kind === "index" && table && <fields.IndexFields index={draft.index} columns={table.columns} onEventName={value => props.onEventField("name", value)} onEventQuoted={value => props.onEventField("quoted", value)} onEventUnique={value => props.onEventField("unique", value)} onEventToggleColumn={id => props.onEventToggleKeyColumn(id, false)} onEventMoveColumn={(id, direction) => props.onEventMoveKeyColumn(id, direction, false)} />}
    {/* Namespace settings */}
    {/* Enum settings */}
    {draft.kind === "enum" && <fields.EnumFields enum={draft.enum} onEventName={value => props.onEventField("name", value)} onEventQuoted={value => props.onEventField("quoted", value)} onEventDescription={value => props.onEventField("description", value)} onEventLabel={props.onEventEnumLabel} onEventAddLabel={props.onEventAddEnumLabel} onEventDeleteLabel={props.onEventDeleteEnumLabel} />}
    {/* Catalog selection and editor actions */}
    {draft.kind === "catalog" ? <>
      {(props.document.enums ?? []).map(item => <button type="button" className="button" key={item.id} onClick={() => props.onEventSelectCatalog(item.id)}>{item.name.name}</button>)}
      <button type="button" className="button" onClick={props.onEventAddCatalog}>Add enum</button>
    </> : <div className="studio-editor-actions"><button type="button" className="button" onClick={props.onEventApply}>Apply</button>{draft.kind === "constraint" && draft.fromConnection
      ? <button type="button" className="button" onClick={props.onEventClose}>Cancel</button>
      : <button type="button" className="button" onClick={props.onEventDelete}>Delete</button>}</div>}
  </div>;
}
