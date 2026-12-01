import * as React from "react";
import { Handle, Position, type NodeProps } from "reactflow";
import { FaPlus } from "react-icons/fa6";
import * as types from "../../../../shared/relational.types.js";

// ============================================================ //
//                                                              //
//   ORM DIAGRAM                                               //
//                                                              //
//   Renders the Studio table strip, title and inline rows.     //
//   Stable column handles represent physical foreign keys.    //
//   The page owns drafts, edits and the floating information UI. //
//                                                              //
// ============================================================ //

export type StudioTableData = {
  table: types.Table;
  qualifiedName: string;
  headerName: string;
  editingName: boolean;
  columnNames: Record<string, string>;
  color: string;
  onEventTableName: (tableId: string, value: string) => void;
  onEventEditTableName: (tableId: string) => void;
  onEventCancelTableName: (tableId: string) => void;
  onEventCommitTableName: (tableId: string) => void;
  onEventColumnName: (columnId: string, value: string) => void;
  onEventFocusTable: (tableId: string) => void;
  onEventCommitColumnName: (tableId: string, columnId: string) => void;
  onEventColumnType: (tableId: string, columnId: string, value: types.SqlType["name"]) => void;
  onEventNullable: (tableId: string, columnId: string, value: boolean) => void;
  onEventSelectTable: (tableId: string) => void;
  onEventSelectColumn: (tableId: string, columnId: string) => void;
  onEventKeyDown: (tableId: string, event: React.KeyboardEvent<HTMLDivElement>) => void;
};

export default function ORMDiagram({ data }: NodeProps<StudioTableData>) {
  return <div className="diagram" onKeyDown={event => data.onEventKeyDown(data.table.id, event)}>
    <div className="object-name-row" onDoubleClick={event => {
      if (!data.editingName && !(event.target as Element).closest(".table-meta-btn")) {
        data.onEventEditTableName(data.table.id);
      }
    }}>
      {data.editingName ? <input
        autoFocus
        type="text"
        value={data.headerName}
        aria-label={`Table name ${data.table.name.name}`} onChange={(event) => data.onEventTableName(data.table.id, event.target.value)} onBlur={() => data.onEventCommitTableName(data.table.id)}
        className="object-name nodrag"
        onKeyDown={event => {
          if (event.key === "Escape") {
            event.stopPropagation();
            data.onEventCancelTableName(data.table.id);
          }
        }}
        style={{
          borderTop: `20px solid ${data.color}`,
        }}
      /> : <div
        className="object-name orm-table-grip"
        role="button"
        tabIndex={0}
        title="Drag to move. Double-click to rename."
        aria-label={`Rename table ${data.table.name.name}`}
        style={{ borderTop: `20px solid ${data.color}` }}
        onKeyDown={event => {
          if (event.key !== "Enter" && event.key !== "F2") return;
          if (event.shiftKey || event.ctrlKey) return;
          event.preventDefault();
          event.stopPropagation();
          data.onEventEditTableName(data.table.id);
        }}
      >{data.headerName}</div>}
      <button
        type="button"
        className="table-meta-btn nodrag" aria-label={`Table information ${data.table.name.name}`}
        onClick={() => data.onEventSelectTable(data.table.id)}
      >
        i
      </button>
    </div>
    <div className="table-name">({data.qualifiedName})</div>
    <div className="grid-table designer-glass">
      {data.table.columns.map(column => (
        <div className="orm-table-row" key={column.id}>
          <Handle type="target" position={Position.Left} id={column.id} className="orm-column-target" />
          <select className="nodrag" aria-label={`Nullability ${column.name.name}`} value={(column.nullable ?? true) ? "nullable" : "required"} onChange={event => data.onEventNullable(data.table.id, column.id, event.target.value === "nullable")}>
            <option value="required">required</option>
            <option value="nullable">nullable</option>
          </select>
          <input className="nodrag nopan" aria-label={`Column name ${column.name.name}`} value={data.columnNames[column.id]}
            onMouseDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}
            onFocus={() => data.onEventFocusTable(data.table.id)}
            onChange={event => data.onEventColumnName(column.id, event.target.value)}
            onBlur={() => data.onEventCommitColumnName(data.table.id, column.id)} />
          <select className="nodrag" aria-label={`Column type ${column.name.name}`} value={column.type.name} onChange={event => data.onEventColumnType(data.table.id, column.id, event.target.value as types.SqlType["name"])}>
            {types.sqlTypeNames.map(name => <option key={name} value={name}>{name}{name === column.type.name ? "[]".repeat(column.type.array_dimensions ?? 0) : ""}</option>)}
          </select>
          <button type="button" className="arrowBtn nodrag" aria-label={`Column information ${column.name.name}`} onClick={() => data.onEventSelectColumn(data.table.id, column.id)}><FaPlus /></button>
          <Handle type="source" position={Position.Right} id={column.id} className="orm-column-source" />
        </div>
      ))}
    </div>
  </div>;
}

