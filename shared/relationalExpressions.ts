import * as sql from "pgsql-ast-parser";
import type * as types from "./relational.types.js";

const builtInAggregates = new Set(["count", "sum", "avg", "min", "max", "array_agg", "string_agg", "json_agg", "jsonb_agg"]);

function expressionVisitor(label: string, checkReference: (reference: sql.ExprRef) => void): sql.IAstVisitor {
  return sql.astVisitor(visitor => ({
    ref: checkReference,
    select: () => { throw new Error(`${label} must not contain queries`); },
    parameter: () => { throw new Error(`${label} must not contain parameter placeholders`); },
    call: expression => {
      const { schema, name } = expression.function;
      const aggregate = (!schema || schema === "pg_catalog") && builtInAggregates.has(name);
      if (aggregate || expression.distinct || expression.orderBy || expression.filter || expression.withinGroup || expression.over) {
        throw new Error(`${label} must not contain aggregate or window functions`);
      }
      visitor.super().call(expression);
    },
  }));
}

export function validateSqlExpressions(table: types.Table, tableName = table.name.name): void {
  const columnNames = new Set(table.columns.map(column => column.name.name));
  for (const column of table.columns) {
    if (column.default == null) continue;
    const label = `${tableName}.${column.name.name} default`;
    const expression = parseExpression(column.default, label);
    const visitor = expressionVisitor(label, () => { throw new Error(`${label} must not reference columns`); });
    visitor.expr(expression);
  }
  for (const constraint of table.constraints ?? []) {
    if (constraint.kind !== "check") continue;
    const label = `${tableName} ${constraint.name?.name ?? "check"}`;
    const expression = parseExpression(constraint.expression, label);
    const visitor = expressionVisitor(label, reference => {
      if (reference.table || !columnNames.has(reference.name)) throw new Error(`${label} references unknown or qualified column ${reference.name}`);
    });
    visitor.expr(expression);
  }
}

function parseExpression(value: string, label: string): sql.Expr {
  try {
    return sql.parse(value, "expr");
  } catch (error) {
    throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function renameCheckColumn(table: types.Table, oldName: string, newName: string): types.Table {
  const mapper = sql.astMapper(() => ({ ref: reference => reference.name === oldName ? { ...reference, name: newName } : reference }));
  return {
    ...table,
    constraints: (table.constraints ?? []).map(constraint => {
      if (constraint.kind !== "check") return constraint;
      const expression = mapper.expr(sql.parse(constraint.expression, "expr"));
      if (!expression) throw new Error("Renaming removed the check expression");
      return { ...constraint, expression: sql.toSql.expr(expression) };
    }),
  };
}
