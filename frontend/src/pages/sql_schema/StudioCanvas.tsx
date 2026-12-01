import * as React from "react";
import ReactFlow, { Background, Controls, useUpdateNodeInternals, type NodeChange, type ReactFlowInstance, type Connection } from "reactflow";
import { LuPlus } from "react-icons/lu";
import { useKeyboardShortcuts } from "../../customHooks";
import OptionSelectorButton from "../../components/buttons/OptionSelectorButton";
import MUISpeedDial from "../../components/buttons/SpeedDial";
import ORMDiagram, { type StudioTableData } from "./ORMDiagram";
import StudioForeignKey from "./StudioForeignKey";
import StudioEditor from "./StudioEditor";
import * as types from "../../../../shared/relational.types.js";
import * as editing from "./relationalEditing";
import * as diagram from "./relationalDiagram";
import { validateRelational } from "../../../../shared/validateRelational.js";
import type { EditorDraft, EditorField } from "./StudioState";
import "reactflow/dist/style.css";
import "./Studio.css";
import "./StudioOrm.css";

const nodeTypes = { relational: ORMDiagram };
const edgeTypes = { foreignKey: StudioForeignKey };

// ============================================================ //
//                                                              //
//   STUDIO CANVAS                                              //
//                                                              //
//   Renders the schema canvas and floating Studio editors.     //
//   The designer page uses this hook for diagram interactions. //
//                                                              //
// ============================================================ //

type StudioCanvasProps = {
  canvasKey: number;
  shortcutsEnabled: boolean;
  speedDialActions: React.ComponentProps<typeof MUISpeedDial>["actions"];
  compileControl: React.ReactNode;
  document: types.SchemaDocument;
  onEventDocument: (document: types.SchemaDocument) => void;
  onEventError: (message: string) => void;
};

export function useStudioCanvas(props: StudioCanvasProps) {
  const schemaDocument = props.document;
  const latestDocument = React.useRef(schemaDocument);
  React.useLayoutEffect(() => { latestDocument.current = schemaDocument; }, [schemaDocument]);
  const setSchemaDocument = (next: types.SchemaDocument) => {
    if (next === latestDocument.current) return;
    latestDocument.current = next;
    props.onEventDocument(next);
  };
  // ====================== //
  //                        //
  //   STATE VARIABLES      //
  //                        //
  // ====================== //
  const [editor, setEditor] = React.useState<EditorDraft>();
  const [inlineNames, setInlineNames] = React.useState<Record<string, string>>({});
  const [editingTableName, setEditingTableName] = React.useState<string>();
  const [selectedTable, setSelectedTable] = React.useState<string>();
  const [tableSizes, setTableSizes] = React.useState<Record<string, { width: number; height: number }>>({});
  const [viewRequest, setViewRequest] = React.useState<{ tableId: string; editor?: boolean }>();
  const flow = React.useRef<ReactFlowInstance | null>(null);
  const canvas = React.useRef<HTMLDivElement>(null);
  const updateNodeInternals = useUpdateNodeInternals();

  // ====================== //
  //                        //
  //   SIDE EFFECTS         //
  //                        //
  // ====================== //
  React.useLayoutEffect(() => {
    setEditor(undefined);
    setInlineNames({});
    setEditingTableName(undefined);
    setSelectedTable(undefined);
    setTableSizes({});
    setViewRequest(undefined);
  }, [props.canvasKey]);
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => (schemaDocument.tables ?? []).forEach(table => updateNodeInternals(table.id)));
    return () => cancelAnimationFrame(frame);
  }, [schemaDocument.tables, updateNodeInternals]);
  React.useEffect(() => {
    if (!viewRequest || !flow.current) return;
    const frame = requestAnimationFrame(() => {
      const node = flow.current?.getNode(viewRequest.tableId);
      if (node) {
        const width = canvas.current?.clientWidth ?? 1000;
        const editorWidth = viewRequest.editor && width > 1199 ? 640 : 0;
        const zoom = Math.min(0.72, (width - editorWidth - 40) / 580);
        flow.current?.setCenter(node.position.x + 290 + editorWidth / (2 * zoom), node.position.y + (node.height || 160) / 2, { zoom });
      }
      setViewRequest(undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [viewRequest]);

  // ====================== //
  //                        //
  //   UI EVENT HANDLERS    //
  //                        //
  // ====================== //
  // ------------------------------------------------------ Document
  const handleEventKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") setEditor(undefined);
  };
  const handleEventCloseEditor = () => setEditor(undefined);
  const handleEventFlowInit = (instance: ReactFlowInstance) => { flow.current = instance; };
  const handleEventEdgeClick = (_event: React.MouseEvent, edge: { source: string; id: string }) => {
    if (editor?.kind === "constraint" && editor.fromConnection && editor.constraint.id === edge.id) return;
    handleEventSelectConstraint(edge.source, edge.id);
  };
  const handleEventFailure = (failure: unknown) => {
    props.onEventError(failure instanceof Error ? failure.message : String(failure));
  };
  const handleEventNodesChange = (changes: NodeChange[]) => {
    const measurements = changes.filter(change => change.type === "dimensions");
    if (measurements.length) setTableSizes(current => {
      let next = current;
      for (const { id, dimensions } of measurements) {
        if (!dimensions || (next[id]?.width === dimensions.width && next[id]?.height === dimensions.height)) continue;
        next = { ...next, [id]: dimensions };
      }
      return next;
    });
    let next = latestDocument.current;
    for (const change of changes) {
      if (change.type !== "position" || !change.position) continue;
      const previous = diagram.tablePosition(next, change.id);
      if (previous.x !== change.position.x || previous.y !== change.position.y) {
        next = diagram.moveTable(next, change.id, change.position.x, change.position.y);
      }
    }
    setSchemaDocument(next);
  };
  const handleEventViewport = (_event: unknown, viewport: { x: number; y: number; zoom: number }) => {
    const previous = latestDocument.current.diagram?.viewport;
    if (previous?.x === viewport.x && previous?.y === viewport.y && previous?.zoom === viewport.zoom) return;
    setSchemaDocument(diagram.setViewport(latestDocument.current, viewport.x, viewport.y, viewport.zoom));
  };

  // ------------------------------------------------------ Table
  const handleEventCreateTable = () => {
    try {
      const namespace = schemaDocument.namespaces?.find(item => item.name.name === "public") ?? schemaDocument.namespaces?.[0] ?? { id: crypto.randomUUID(), name: { name: "public" } };
      let number = 1;
      while (schemaDocument.tables?.some(table => table.namespace_id === namespace.id && table.name.name === "table_" + number)) number++;
      const key = crypto.randomUUID();
      const table: types.Table = { id: crypto.randomUUID(), namespace_id: namespace.id, name: { name: "table_" + number }, columns: [{ id: key, name: { name: "id" }, type: { name: "integer" }, nullable: false, identity: { generation: "by_default" } }], constraints: [{ id: crypto.randomUUID(), kind: "primary_key", column_ids: [key] }], indexes: [] };
      const base = schemaDocument.namespaces?.length ? schemaDocument : { ...schemaDocument, namespaces: [namespace] };
      const next = editing.replaceTable(base, table);
      const { x, y } = diagram.tablePosition(next, table.id);
      const moved = diagram.moveTable(next, table.id, x, y);
      const color = `#${Array.from({ length: 3 }, () => Math.floor(Math.random() * 200).toString(16).padStart(2, "0")).join("")}`;
      const positions = (moved.diagram?.tables ?? []).map(position => position.table_id === table.id ? { ...position, color } : position);
      setSchemaDocument({ ...moved, diagram: { ...moved.diagram, tables: positions } });
      setEditor(undefined);
      setViewRequest({ tableId: table.id });
      props.onEventError("");
    } catch (failure) { handleEventFailure(failure); }
  };
  const handleEventSelectTable = (tableId: string) => {
    setViewRequest({ tableId, editor: true });
    if (editor?.kind === "table" && editor.table.id === tableId) { setEditor(undefined); return; }
    const table = getTable(tableId);
    setEditor({ kind: "table", table: structuredClone(table), color: schemaDocument.diagram?.tables?.find(item => item.table_id === tableId)?.color ?? "#03c9d7" });
    props.onEventError("");
  };
  const handleEventTableName = (tableId: string, value: string) => { setInlineNames(previous => ({ ...previous, [tableId]: value })); setEditor(undefined); };
  const handleEventCancelTableName = (tableId: string) => {
    setEditingTableName(undefined);
    clearInline(tableId);
  };
  const handleEventCommitTableName = (tableId: string) => {
    const value = inlineNames[tableId];
    handleEventCancelTableName(tableId);
    if (value === undefined) return;
    try {
      const next = editing.replaceTable(schemaDocument, { ...getTable(tableId), name: identifier(value) });
      setSchemaDocument(next);
      props.onEventError("");
    } catch (failure) { handleEventFailure(failure); }
  };
  const handleEventRemoveLastColumn = (tableId: string) => {
    try {
      const table = getTable(tableId);
      setSchemaDocument(table.columns.length === 1 ? editing.deleteTable(schemaDocument, tableId) : editing.deleteColumn(schemaDocument, tableId, table.columns[table.columns.length - 1].id));
      if (table.columns.length === 1) setSelectedTable(undefined);
      setEditor(undefined);
      props.onEventError("");
    } catch (failure) { handleEventFailure(failure); }
  };
  const handleEventTableKeyDown = (tableId: string, event: React.KeyboardEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest(".studio-editor")) return;
    if (event.key === "Enter" && event.shiftKey && event.ctrlKey) {
      event.preventDefault();
      if (!event.repeat) handleEventCreateTable();
    }
    else if (event.key === "Enter" && event.shiftKey) { event.preventDefault(); handleEventAddColumn(tableId); }
    else if (event.key === "Backspace" && event.shiftKey && event.ctrlKey) {
      event.preventDefault();
      if (!event.repeat) handleEventRemoveLastColumn(activeTable ?? tableId);
    } else if (event.key === "Enter" && !event.shiftKey) (event.target as HTMLElement).blur();
  };

  // ------------------------------------------------------ Column
  const handleEventSelectColumn = (tableId: string, columnId: string) => {
    setViewRequest({ tableId, editor: true });
    if (editor?.kind === "column" && editor.column.id === columnId) { setEditor(undefined); return; }
    const column = getColumn(tableId, columnId);
    setEditor({ kind: "column", tableId, column: structuredClone(column) });
    props.onEventError("");
  };
  const handleEventAddColumn = (tableId: string) => {
    const table = getTable(tableId);
    let number = 1;
    while (table.columns.some(column => column.name.name === "column_" + number)) number++;
    const column: types.Column = { id: crypto.randomUUID(), name: { name: "column_" + number }, type: { name: "text" }, nullable: true };
    setSchemaDocument(editing.replaceColumn(schemaDocument, tableId, column));
    setEditor({ kind: "column", tableId, column });
    props.onEventError("");
  };
  const handleEventColumnName = (columnId: string, value: string) => { setInlineNames(previous => ({ ...previous, [columnId]: value })); setEditor(undefined); };
  const handleEventCommitColumnName = (tableId: string, columnId: string) => {
    const value = inlineNames[columnId];
    if (value === undefined) return;
    try {
      const next = editing.replaceColumn(schemaDocument, tableId, { ...getColumn(tableId, columnId), name: identifier(value) });
      setSchemaDocument(next);
      clearInline(columnId);
      props.onEventError("");
    } catch (failure) { handleEventFailure(failure); }
  };
  const handleEventColumnType = (tableId: string, columnId: string, name: types.SqlType["name"]) => {
    const column = getColumn(tableId, columnId);
    const candidate = { ...column, type: changedType(column.type, name) };
    try { setSchemaDocument(editing.replaceColumn(schemaDocument, tableId, candidate)); setEditor(undefined); props.onEventError(""); }
    catch (failure) { setEditor({ kind: "column", tableId, column: candidate }); handleEventFailure(failure); }
  };
  const handleEventNullable = (tableId: string, columnId: string, nullable: boolean) => {
    try { setSchemaDocument(editing.replaceColumn(schemaDocument, tableId, { ...getColumn(tableId, columnId), nullable })); setEditor(undefined); props.onEventError(""); }
    catch (failure) { handleEventFailure(failure); }
  };
  const handleEventMoveColumn = (direction: -1 | 1) => {
    if (editor?.kind !== "column") return;
    const columns = getTable(editor.tableId).columns.map(item => item.id);
    const from = columns.indexOf(editor.column.id);
    const to = from + direction;
    if (to < 0 || to >= columns.length) return;
    [columns[from], columns[to]] = [columns[to], columns[from]];
    setSchemaDocument(editing.reorderColumns(schemaDocument, editor.tableId, columns));
  };

  // ------------------------------------------------------ Constraint
  const handleEventAddConstraint = (tableId: string, kind: types.KeyConstraint["kind"] | "foreign_key" | "check") => {
    setViewRequest({ tableId, editor: true });
    const id = crypto.randomUUID();
    const constraint: editing.RelationalConstraint = kind === "check" ? { id, kind, expression: "" } : kind === "foreign_key" ? { id, kind, column_ids: [], target_table_id: tableId, target_column_ids: [] } : { id, kind, column_ids: [] };
    setEditor({ kind: "constraint", tableId, constraint });
    props.onEventError("");
  };
  const handleEventSelectConstraint = (tableId: string, constraintId: string) => {
    setViewRequest({ tableId, editor: true });
    const table = getTable(tableId);
    const constraint = table.constraints?.find(item => item.id === constraintId);
    if (!constraint) throw new Error("Selected constraint no longer exists");
    setEditor({ kind: "constraint", tableId, constraint: structuredClone(constraint) });
    props.onEventError("");
  };
  const handleEventConnect = (connection: Connection) => {
    if (!connection.source || !connection.target || !connection.sourceHandle || !connection.targetHandle) return;
    setViewRequest({ tableId: connection.source, editor: true });
    setEditor({ kind: "constraint", fromConnection: true, tableId: connection.source, constraint: { id: crypto.randomUUID(), kind: "foreign_key", column_ids: [connection.sourceHandle], target_table_id: connection.target, target_column_ids: [connection.targetHandle] } });
    props.onEventError("");
  };
  const handleEventAddIndex = (tableId: string) => {
    setViewRequest({ tableId, editor: true });
    setEditor({ kind: "index", tableId, index: { id: crypto.randomUUID(), name: { name: "index_" + ((getTable(tableId).indexes?.length ?? 0) + 1) }, column_ids: [], method: "btree" } });
    props.onEventError("");
  };
  const handleEventSelectIndex = (tableId: string, indexId: string) => {
    setViewRequest({ tableId, editor: true });
    const index = getTable(tableId).indexes?.find(item => item.id === indexId);
    if (!index) throw new Error("Selected index no longer exists");
    setEditor({ kind: "index", tableId, index: structuredClone(index) });
    props.onEventError("");
  };
  const handleEventToggleKeyColumn = (columnId: string, target: boolean) => {
    setEditor(previous => {
      if (previous?.kind === "index") return { ...previous, index: { ...previous.index, column_ids: toggled(previous.index.column_ids, columnId) } };
      if (previous?.kind !== "constraint" || previous.constraint.kind === "check") return previous;
      const constraint = previous.constraint;
      if (target && constraint.kind === "foreign_key") return { ...previous, constraint: { ...constraint, target_column_ids: toggled(constraint.target_column_ids, columnId) } };
      return { ...previous, constraint: { ...constraint, column_ids: toggled(constraint.column_ids, columnId) } };
    });
  };
  const handleEventMoveKeyColumn = (columnId: string, direction: -1 | 1, target: boolean) => {
    setEditor(previous => {
      if (previous?.kind === "index") return { ...previous, index: { ...previous.index, column_ids: moved(previous.index.column_ids, columnId, direction) } };
      if (previous?.kind !== "constraint" || previous.constraint.kind === "check") return previous;
      const constraint = previous.constraint;
      if (target && constraint.kind === "foreign_key") return { ...previous, constraint: { ...constraint, target_column_ids: moved(constraint.target_column_ids, columnId, direction) } };
      return { ...previous, constraint: { ...constraint, column_ids: moved(constraint.column_ids, columnId, direction) } };
    });
  };

  // ------------------------------------------------------ Enum
  const handleEventSelectCatalog = (id: string) => {
    const value = schemaDocument.enums?.find(item => item.id === id);
    if (!value) return;
    setEditor({ kind: "enum", enum: structuredClone(value) });
    props.onEventError("");
  };
  const handleEventAddCatalog = () => {
    const namespace = schemaDocument.namespaces?.find(item => item.name.name === "public") ?? schemaDocument.namespaces?.[0];
    setEditor({ kind: "enum", enum: { id: crypto.randomUUID(), namespace_id: namespace?.id ?? crypto.randomUUID(), name: { name: "enum_" + ((schemaDocument.enums?.length ?? 0) + 1) }, values: ["value"] } });
    props.onEventError("");
  };
  const handleEventEnumLabel = (index: number, value: string) => setEditor(previous => previous?.kind === "enum" ? { ...previous, enum: { ...previous.enum, values: previous.enum.values.map((item, position) => position === index ? value : item) } } : previous);
  const handleEventAddEnumLabel = () => setEditor(previous => previous?.kind === "enum" ? { ...previous, enum: { ...previous.enum, values: [...previous.enum.values, ""] } } : previous);
  const handleEventDeleteEnumLabel = (index: number) => setEditor(previous => previous?.kind === "enum" ? { ...previous, enum: { ...previous.enum, values: previous.enum.values.filter((_item, position) => position !== index) } } : previous);

  // ------------------------------------------------------ Editor
  const handleEventEditorField = (field: EditorField, value: string | boolean) => {
    setEditor(previous => {
      if (!previous) return previous;
      if (field === "color" && previous.kind === "table") return { ...previous, color: String(value) };
      if (previous.kind === "table") {
        const table = previous.table;
        if (field === "name" || field === "quoted") return { ...previous, table: { ...table, name: field === "name" ? { ...table.name, name: String(value) } : { ...table.name, quoted: Boolean(value) } } };
        if (field === "description") return { ...previous, table: { ...table, description: String(value) || null } };
      } else if (previous.kind === "column") {
        const column = previous.column;
        if (field === "name" || field === "quoted") return { ...previous, column: { ...column, name: field === "name" ? { ...column.name, name: String(value) } : { ...column.name, quoted: Boolean(value) } } };
        if (field === "type") return { ...previous, column: { ...column, type: changedType(column.type, value as types.SqlType["name"]) } };
        if (field === "length" || field === "precision" || field === "scale" || field === "time_precision") return { ...previous, column: { ...column, type: { ...column.type, [field]: value === "" ? null : Number(value) } } };
        if (field === "array_dimensions") return { ...previous, column: { ...column, type: { ...column.type, array_dimensions: value === "" ? 0 : Number(value) } } };
        if (field === "enum_id") return { ...previous, column: { ...column, type: { ...column.type, enum_id: String(value) || null } } };
        if (field === "nullable") return { ...previous, column: { ...column, nullable: Boolean(value) } };
        if (field === "default" || field === "description") return { ...previous, column: { ...column, [field]: String(value) || null } };
        if (field === "generation") return { ...previous, column: { ...column, serial: value === "serial", identity: value === "always" || value === "by_default" ? { ...column.identity, generation: value } : null, nullable: value === "none" ? column.nullable : false } };
        if (field === "start" || field === "increment" || field === "min_value" || field === "max_value" || field === "cache") return { ...previous, column: { ...column, identity: { ...column.identity, [field]: String(value) || null } } };
        if (field === "cycle") return { ...previous, column: { ...column, identity: { ...column.identity, cycle: Boolean(value) } } };
      } else if (previous.kind === "constraint") {
        const constraint = previous.constraint;
        if (field === "name") return { ...previous, constraint: { ...constraint, name: value === "" ? null : { ...constraint.name, name: String(value) } } };
        if (field === "quoted") return { ...previous, constraint: { ...constraint, name: { name: constraint.name?.name ?? "", quoted: Boolean(value) } } };
        if (field === "expression" && constraint.kind === "check") return { ...previous, constraint: { ...constraint, expression: String(value) } };
        if (constraint.kind !== "check" && (field === "deferrable" || field === "initially_deferred")) return { ...previous, constraint: { ...constraint, [field]: Boolean(value) } };
        if (constraint.kind === "foreign_key") {
          if (field === "unique") return { ...previous, addUnique: Boolean(value) };
          if (field === "target_table_id") return { ...previous, constraint: { ...constraint, target_table_id: String(value), target_column_ids: [] } };
          if (field === "on_delete" || field === "on_update") return { ...previous, constraint: { ...constraint, [field]: value as types.ForeignKey["on_delete"] } };
          if (field === "match") return { ...previous, constraint: { ...constraint, match: value as types.ForeignKey["match"] } };
        }
      } else if (previous.kind === "index") {
        if (field === "name" || field === "quoted") return { ...previous, index: { ...previous.index, name: field === "name" ? { ...previous.index.name, name: String(value) } : { ...previous.index.name, quoted: Boolean(value) } } };
        if (field === "unique") return { ...previous, index: { ...previous.index, unique: Boolean(value) } };
      } else if (previous.kind === "enum") {
        if (field === "name" || field === "quoted") return { ...previous, enum: { ...previous.enum, name: field === "name" ? { ...previous.enum.name, name: String(value) } : { ...previous.enum.name, quoted: Boolean(value) } } };
        if (field === "description") return { ...previous, enum: { ...previous.enum, description: String(value) || null } };
      }
      throw new Error("Field does not belong to the selected editor");
    });
  };
  const handleEventApplyEditor = () => {
    if (!editor || editor.kind === "catalog") return;
    try {
      let next = schemaDocument;
      if (editor.kind === "table") {
        next = editing.replaceTable(next, { ...getTable(editor.table.id), namespace_id: editor.table.namespace_id, name: editor.table.name, description: editor.table.description });
        const positions = next.diagram?.tables ?? [];
        const position = diagram.tablePosition(next, editor.table.id);
        const updated = { table_id: editor.table.id, ...position, color: editor.color };
        next = validateRelational({ ...next, diagram: { ...next.diagram, tables: positions.some(item => item.table_id === editor.table.id) ? positions.map(item => item.table_id === editor.table.id ? updated : item) : [...positions, updated] } });
      } else if (editor.kind === "column") next = editing.replaceColumn(next, editor.tableId, editor.column);
      else if (editor.kind === "constraint") {
        const { tableId, constraint, addUnique } = editor;
        if (constraint.kind === "foreign_key" && addUnique && !editing.columnsAreUnique(getTable(tableId), constraint.column_ids)) {
          next = editing.replaceConstraint(next, tableId, {
            id: crypto.randomUUID(),
            kind: "unique",
            column_ids: constraint.column_ids,
          });
        }
        next = editing.replaceConstraint(next, tableId, constraint);
      }
      else if (editor.kind === "index") next = editing.replaceIndex(next, editor.tableId, editor.index);
      else if (editor.kind === "enum") {
        const enums = next.enums ?? [];
        const namespaces = next.namespaces?.length ? next.namespaces : [{ id: editor.enum.namespace_id, name: { name: "public" } }];
        next = validateRelational({ ...next, namespaces, enums: enums.some(item => item.id === editor.enum.id) ? enums.map(item => item.id === editor.enum.id ? editor.enum : item) : [...enums, editor.enum] });
      }
      setSchemaDocument(next);
      setEditor(undefined);
      props.onEventError("");
    } catch (failure) { handleEventFailure(failure); }
  };
  const handleEventDeleteEditor = () => {
    if (!editor || editor.kind === "catalog") return;
    try {
      let next = schemaDocument;
      if (editor.kind === "table") next = editing.deleteTable(next, editor.table.id);
      else if (editor.kind === "column") next = editing.deleteColumn(next, editor.tableId, editor.column.id);
      else if (editor.kind === "constraint") next = editing.deleteConstraint(next, editor.tableId, editor.constraint.id);
      else if (editor.kind === "index") next = editing.deleteIndex(next, editor.tableId, editor.index.id);
      else if (editor.kind === "enum") next = validateRelational({ ...next, enums: (next.enums ?? []).filter(item => item.id !== editor.enum.id) });
      setSchemaDocument(next);
      setEditor(undefined);
      props.onEventError("");
    } catch (failure) { handleEventFailure(failure); }
  };

  // ====================== //
  //                        //
  //   UTILS METHODS        //
  //                        //
  // ====================== //
  const getTable = (tableId: string) => {
    const table = schemaDocument.tables?.find(item => item.id === tableId);
    if (!table) throw new Error("Selected table no longer exists");
    return table;
  };
  const getColumn = (tableId: string, columnId: string) => {
    const column = getTable(tableId).columns.find(item => item.id === columnId);
    if (!column) throw new Error("Selected column no longer exists");
    return column;
  };
  const clearInline = (id: string) => setInlineNames(previous => { const next = { ...previous }; delete next[id]; return next; });
  const identifier = (value: string): types.SqlIdentifier => ({ name: value, quoted: !/^[a-z_][a-z0-9_$]*$/.test(value) });
  const changedType = (previous: types.SqlType, name: types.SqlType["name"]): types.SqlType => previous.name === name ? previous : { name, array_dimensions: previous.array_dimensions ?? 0 };
  const toggled = (values: string[], id: string) => values.includes(id) ? values.filter(value => value !== id) : [...values, id];
  const moved = (values: string[], id: string, direction: -1 | 1) => {
    const next = [...values];
    const from = next.indexOf(id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= next.length) return values;
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  };
  const globalEditor = editor && ["catalog", "enum"].includes(editor.kind);
  const activeTable = editor
    ? editor.kind === "table" ? editor.table.id : "tableId" in editor ? editor.tableId : undefined
    : editingTableName ?? selectedTable;
  useKeyboardShortcuts(props.shortcutsEnabled ? [
    { shortcut: ["Control", "Shift", "ENTER"], callback: handleEventCreateTable },
    ...(activeTable ? [{
      shortcut: ["Control", "Shift", "BACKSPACE"],
      callback: () => handleEventRemoveLastColumn(activeTable),
    }] : []),
  ] : []);
  const editorElement = editor ? <StudioEditor draft={editor} document={schemaDocument} global={Boolean(globalEditor)} onEventField={handleEventEditorField} onEventApply={handleEventApplyEditor} onEventDelete={handleEventDeleteEditor} onEventClose={handleEventCloseEditor} onEventAddColumn={handleEventAddColumn} onEventMoveColumn={handleEventMoveColumn} onEventAddConstraint={handleEventAddConstraint} onEventSelectConstraint={handleEventSelectConstraint} onEventAddIndex={handleEventAddIndex} onEventSelectIndex={handleEventSelectIndex} onEventToggleKeyColumn={handleEventToggleKeyColumn} onEventMoveKeyColumn={handleEventMoveKeyColumn} onEventSelectCatalog={handleEventSelectCatalog} onEventAddCatalog={handleEventAddCatalog} onEventEnumLabel={handleEventEnumLabel} onEventAddEnumLabel={handleEventAddEnumLabel} onEventDeleteEnumLabel={handleEventDeleteEnumLabel} /> : undefined;
  const nodes = (schemaDocument.tables ?? []).map(table => {
    const data: StudioTableData = {
      table, qualifiedName: (schemaDocument.namespaces?.find(item => item.id === table.namespace_id)?.name.name ?? "") + "." + table.name.name,
      headerName: inlineNames[table.id] ?? table.name.name,
      editingName: editingTableName === table.id,
      columnNames: Object.fromEntries(table.columns.map(column => [column.id, inlineNames[column.id] ?? column.name.name])),
      color: schemaDocument.diagram?.tables?.find(item => item.table_id === table.id)?.color ?? "#03c9d7",
      onEventTableName: handleEventTableName, onEventCommitTableName: handleEventCommitTableName, onEventColumnName: handleEventColumnName, onEventCommitColumnName: handleEventCommitColumnName, onEventColumnType: handleEventColumnType, onEventNullable: handleEventNullable, onEventSelectTable: handleEventSelectTable, onEventSelectColumn: handleEventSelectColumn, onEventKeyDown: handleEventTableKeyDown,
      onEventEditTableName: setEditingTableName,
      onEventFocusTable: setSelectedTable,
      onEventCancelTableName: handleEventCancelTableName,
    };
    // React Flow hides unmeasured nodes, which blurs any focused field inside them.
    return { id: table.id, type: "relational", position: diagram.tablePosition(schemaDocument, table.id), ...tableSizes[table.id], data };
  });
  const edges = diagram.foreignKeyEdges(schemaDocument);
  if (editor?.kind === "constraint" && editor.fromConnection && editor.constraint.kind === "foreign_key") {
    const constraint = editor.constraint;
    edges.push({
      id: constraint.id,
      source: editor.tableId,
      target: constraint.target_table_id,
      sourceHandle: constraint.column_ids[0],
      targetHandle: constraint.target_column_ids[0],
      type: "foreignKey",
      deletable: false,
      focusable: false,
      style: { strokeDasharray: "5 4", pointerEvents: "none" },
      data: {
        constraint,
        lane: edges.filter(edge =>
          (edge.source === editor.tableId && edge.target === constraint.target_table_id) ||
          (edge.target === editor.tableId && edge.source === constraint.target_table_id)
        ).length,
        loopTop: diagram.tablePosition(schemaDocument, editor.tableId).y - 45,
      },
    });
  }

  // ====================== //
  //                        //
  //   UI COMPONENTS        //
  //                        //
  // ====================== //
  const viewport = schemaDocument.diagram?.viewport;
  const view = <div className="sql-schema-studio" onKeyDown={handleEventKeyDown}>
    <div className="studio-tools">
      <OptionSelectorButton primary options={[{ name: "Add table", icon: <LuPlus size={20} className="ml-4" />, sideEffect: handleEventCreateTable }]} />
      {props.compileControl}
    </div>
    <div ref={canvas} className="data-model-canvas">
      <ReactFlow
        key={props.canvasKey}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={handleEventNodesChange}
        onNodeClick={(_, node) => setSelectedTable(node.id)}
        onPaneClick={() => setSelectedTable(undefined)}
        zoomOnDoubleClick={false}
        onConnect={handleEventConnect}
        onEdgeClick={handleEventEdgeClick}
        onMoveEnd={handleEventViewport}
        onInit={handleEventFlowInit}
        defaultViewport={{ x: viewport?.x ?? 0, y: viewport?.y ?? 0, zoom: viewport?.zoom ?? 0.8 }}
        fitView={viewport == null && nodes.length > 0}
        fitViewOptions={{ maxZoom: 0.8 }}
        deleteKeyCode={null}
      >
        <Background /><Controls fitViewOptions={{ maxZoom: 0.8 }} />
      </ReactFlow>
    </div>
    <div className="absolute bottom-[15px] right-[30px] z-10">
      <MUISpeedDial actions={props.speedDialActions} />
    </div>
  </div>;
  return { view, editorElement, onEventCloseEditor: handleEventCloseEditor, onEventOpenEnums: () => setEditor({ kind: "catalog" }) };
}
