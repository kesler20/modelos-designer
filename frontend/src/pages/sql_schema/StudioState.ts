import * as types from "../../../../shared/relational.types.js";
import type { RelationalConstraint } from "./relationalEditing";

export type EditorDraft =
  | { kind: "table"; table: types.Table; color: string }
  | { kind: "column"; tableId: string; column: types.Column }
  | { kind: "constraint"; tableId: string; constraint: RelationalConstraint; fromConnection?: boolean; addUnique?: boolean }
  | { kind: "index"; tableId: string; index: types.Index }
  | { kind: "enum"; enum: types.EnumType }
  | { kind: "catalog" };

export type EditorField = "name" | "quoted" | "description" | "color" | "type" | "length" | "precision" | "scale" | "time_precision" | "enum_id" | "array_dimensions" | "nullable" | "default" | "generation" | "start" | "increment" | "min_value" | "max_value" | "cache" | "cycle" | "expression" | "target_table_id" | "on_delete" | "on_update" | "match" | "deferrable" | "initially_deferred" | "unique";
