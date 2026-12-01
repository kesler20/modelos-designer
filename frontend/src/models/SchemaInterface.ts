import type { SchemaDesign, SchemaDesignSummary, SchemaDocument, SqlDialect } from "../../../shared/relational.types";
import DatabaseInterface from "./DatabaseInterface";
import { workflowError } from "./WorkflowInterface";

type SchemaDraft = Pick<SchemaDesign, "name" | "document"> & { namespace?: string };

export default class SchemaInterface {
  private database = new DatabaseInterface();

  async list(): Promise<SchemaDesignSummary[]> {
    const { result, error } = await this.database.READ<{ schemas: SchemaDesignSummary[] }>("v1/schemas");
    if (!result) throw new Error(workflowError(error));
    return result.schemas;
  }

  async delete(id: string): Promise<void> {
    const { result, error } = await this.database.DELETE<{ deleted: true }>(`v1/schemas/${encodeURIComponent(id)}`);
    if (!result?.deleted) throw new Error(workflowError(error));
  }

  async read(id: string): Promise<SchemaDesign> {
    const { result, error } = await this.database.READ<SchemaDesign>(`v1/schemas/${encodeURIComponent(id)}`);
    if (!result) throw new Error(workflowError(error));
    return result;
  }

  async save(draft: SchemaDraft, id?: string): Promise<SchemaDesign> {
    const { result, error } = id
      ? await this.database.UPDATE<SchemaDraft, SchemaDesign>(`v1/schemas/${encodeURIComponent(id)}`, { name: draft.name, document: draft.document }, "put")
      : await this.database.CREATE<SchemaDraft, SchemaDesign>("v1/schemas", draft);
    if (!result) throw new Error(workflowError(error));
    return result;
  }

  async compile(document: SchemaDocument, dialect: SqlDialect): Promise<string> {
    const { result, error } = await this.database.CREATE<{ document: SchemaDocument; dialect: SqlDialect }, { sql: string }>(
      "v1/schemas/compile", { document, dialect },
    );
    if (!result) throw new Error(workflowError(error));
    return result.sql;
  }
}
