import * as types from "../../../../shared/relational.types.js";
import { renameCheckColumn } from "../../../../shared/relationalExpressions.js";
import { validateRelational } from "../../../../shared/validateRelational.js";

export type RelationalConstraint = types.KeyConstraint | types.ForeignKey | types.CheckConstraint;

export function columnsAreUnique(table: types.Table, columnIds: string[]): boolean {
  const coversKey = (key: { column_ids: string[] }) => key.column_ids.every(id => columnIds.includes(id));
  return (table.constraints ?? []).some(key => (key.kind === "primary_key" || key.kind === "unique") && coversKey(key))
    || (table.indexes ?? []).some(index => index.unique && coversKey(index));
}

export function createDocument(): types.SchemaDocument {
  return { version: 1, namespaces: [{ id: crypto.randomUUID(), name: { name: "public" } }], enums: [], tables: [] };
}

export function replaceTable(document: types.SchemaDocument, table: types.Table): types.SchemaDocument {
  const exists = (document.tables ?? []).some(item => item.id === table.id);
  const tables = exists ? (document.tables ?? []).map(item => item.id === table.id ? table : item) : [...(document.tables ?? []), table];
  return validateRelational({ ...document, tables });
}

export function replaceColumn(document: types.SchemaDocument, tableId: string, column: types.Column): types.SchemaDocument {
  const table = (document.tables ?? []).find(item => item.id === tableId);
  if (!table) throw new Error("Selected table no longer exists");
  const existing = table.columns.find(item => item.id === column.id);
  const renamed = existing && existing.name.name !== column.name.name ? renameCheckColumn(table, existing.name.name, column.name.name) : table;
  const columns = existing ? renamed.columns.map(item => item.id === column.id ? column : item) : [...renamed.columns, column];
  return replaceTable(document, { ...renamed, columns });
}

export function deleteColumn(document: types.SchemaDocument, tableId: string, columnId: string): types.SchemaDocument {
  const table = (document.tables ?? []).find(item => item.id === tableId);
  if (!table) throw new Error("Selected table no longer exists");
  const candidate = { ...document, orm: document.orm ? { ...document.orm, columns: (document.orm.columns ?? []).filter(item => item.column_id !== columnId) } : document.orm };
  return replaceTable(candidate, { ...table, columns: table.columns.filter(item => item.id !== columnId) });
}

export function deleteTable(document: types.SchemaDocument, tableId: string): types.SchemaDocument {
  const table = (document.tables ?? []).find(item => item.id === tableId);
  if (!table) throw new Error("Selected table no longer exists");
  const columnIds = new Set(table.columns.map(column => column.id));
  const foreignKeyIds = new Set((table.constraints ?? []).filter(item => item.kind === "foreign_key").map(item => item.id));
  return validateRelational({
    ...document,
    tables: (document.tables ?? []).filter(item => item.id !== tableId),
    diagram: document.diagram ? { ...document.diagram, tables: (document.diagram.tables ?? []).filter(item => item.table_id !== tableId) } : document.diagram,
    orm: document.orm ? {
      ...document.orm,
      tables: (document.orm.tables ?? []).filter(item => item.table_id !== tableId),
      columns: (document.orm.columns ?? []).filter(item => !columnIds.has(item.column_id)),
      relationships: (document.orm.relationships ?? []).filter(item => !foreignKeyIds.has(item.foreign_key_id)),
    } : document.orm,
  });
}

export function replaceConstraint(document: types.SchemaDocument, tableId: string, constraint: RelationalConstraint): types.SchemaDocument {
  const table = (document.tables ?? []).find(item => item.id === tableId);
  if (!table) throw new Error("Selected table no longer exists");
  const constraints = table.constraints ?? [];
  const exists = constraints.some(item => item.id === constraint.id);
  const columns = constraint.kind === "primary_key"
    ? table.columns.map(column => constraint.column_ids.includes(column.id) ? { ...column, nullable: false } : column)
    : table.columns;
  return replaceTable(document, { ...table, columns, constraints: exists ? constraints.map(item => item.id === constraint.id ? constraint : item) : [...constraints, constraint] });
}

export function deleteConstraint(document: types.SchemaDocument, tableId: string, constraintId: string): types.SchemaDocument {
  const table = (document.tables ?? []).find(item => item.id === tableId);
  if (!table) throw new Error("Selected table no longer exists");
  return replaceTable({ ...document, orm: document.orm ? { ...document.orm, relationships: (document.orm.relationships ?? []).filter(item => item.foreign_key_id !== constraintId) } : document.orm }, { ...table, constraints: (table.constraints ?? []).filter(item => item.id !== constraintId) });
}

export function replaceIndex(document: types.SchemaDocument, tableId: string, index: types.Index): types.SchemaDocument {
  const table = (document.tables ?? []).find(item => item.id === tableId);
  if (!table) throw new Error("Selected table no longer exists");
  const indexes = table.indexes ?? [];
  return replaceTable(document, { ...table, indexes: indexes.some(item => item.id === index.id) ? indexes.map(item => item.id === index.id ? index : item) : [...indexes, index] });
}

export function deleteIndex(document: types.SchemaDocument, tableId: string, indexId: string): types.SchemaDocument {
  const table = (document.tables ?? []).find(item => item.id === tableId);
  if (!table) throw new Error("Selected table no longer exists");
  return replaceTable(document, { ...table, indexes: (table.indexes ?? []).filter(item => item.id !== indexId) });
}

export function reorderColumns(document: types.SchemaDocument, tableId: string, columnIds: string[]): types.SchemaDocument {
  const table = (document.tables ?? []).find(item => item.id === tableId);
  if (!table || columnIds.length !== table.columns.length || new Set(columnIds).size !== columnIds.length) throw new Error("Column order must contain every owned column exactly once");
  const columns = columnIds.map(id => {
    const column = table.columns.find(item => item.id === id);
    if (!column) throw new Error("Column order contains an unknown column");
    return column;
  });
  return replaceTable(document, { ...table, columns });
}

export function exportDocument(document: types.SchemaDocument): string {
  const validated = validateRelational(document);
  const tables = (validated.tables ?? []).map(table => ({
    ...table,
    columns: table.columns.map(column => {
      const identity = column.identity;
      if (!identity) return column;
      return { ...column, identity: {
        ...identity,
        start: identity.start == null ? identity.start : String(identity.start),
        increment: identity.increment == null ? identity.increment : String(identity.increment),
        min_value: identity.min_value == null ? identity.min_value : String(identity.min_value),
        max_value: identity.max_value == null ? identity.max_value : String(identity.max_value),
        cache: identity.cache == null ? identity.cache : String(identity.cache),
      } };
    }),
  }));
  return JSON.stringify({ ...validated, tables }, null, 2) + "\n";
}

export function openDocument(source: string): types.SchemaDocument {
  return validateRelational(JSON.parse(source));
}
