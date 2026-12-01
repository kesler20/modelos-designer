import { z } from "zod";
import DatabaseInterface from "./DatabaseInterface";
import { safeParse } from "../utils";
import { FileUploadRequest } from "@modelOS/dtos";

const FileUploadServiceMessageSchema = z.object({
  message: z.string(),
});

export const FileUploadServiceParamSchema = z.object({
  folder: z.string(),
  filename: z.string().optional(),
});

const FileUploadServiceBodySchema = z.object({
  resourceName: z.string(),
  resourcePath: z.string(),
  resourceContent: z.string(),
});

const FileUploadServiceParamsSchema = z.object({
  folder: z.string(),
  filename: z.string().optional(),
});

export type FileUploadServiceParamType = z.infer<
  typeof FileUploadServiceParamsSchema
>;
export type FileUploadServiceMessageType = z.infer<
  typeof FileUploadServiceMessageSchema
>;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { [key: string]: JsonValue | undefined };

export type FileStorageWriteResourceType<TFile = JsonValue> = {
  resourceName: string;
  resourcePath: string;
  resourceContent: TFile;
};

const parseTypedFile = <TFile>(file: unknown, schema?: z.Schema<TFile>): TFile => {
  if (schema) {
    return safeParse(schema, JSON.stringify(file));
  }

  return file as TFile;
};

/**
 * Thin interface for backend file-system routes in /files.
 * @see backend/src/server.ts
 */
export default class FileStorage {
  private db: DatabaseInterface;

  constructor(baseUrl?: string) {
    this.db = new DatabaseInterface(baseUrl);
  }

  CREATE = async <TFile, TResponse = FileUploadServiceMessageType>(
    resource: FileStorageWriteResourceType<TFile>,
  ) => {
    const payload = FileUploadServiceBodySchema.parse({
      resourceName: resource.resourceName,
      resourcePath: resource.resourcePath,
      resourceContent: JSON.stringify(resource.resourceContent),
    });
    return this.db.CREATE<FileUploadRequest, TResponse>("files", payload);
  };

  READ = async <TFile = unknown>(
    params: FileUploadServiceParamType,
    fileSchema?: z.Schema<TFile>,
  ) => {
    const validated = FileUploadServiceParamsSchema.parse(params);

    if (validated.filename) {
      // GET /files/{folder}/{filename} returns FileReadResponse: { content: <data> }.
      // Unwrap .content so callers always receive the actual file object.
      const response = await this.db.READ<{ content: unknown }>(
        `files/${encodeURIComponent(validated.folder)}/${encodeURIComponent(validated.filename)}`,
      );

      if (response.result !== undefined) {
        return {
          result: parseTypedFile<TFile>(response.result.content, fileSchema),
          error: response.error,
        };
      }

      return {
        result: undefined,
        error: response.error,
      };
    }

    const response = await this.db.READ<unknown[]>(`files/${encodeURIComponent(validated.folder)}`);

    if (response.result !== undefined) {
      return {
        result: response.result.map((file) =>
          parseTypedFile<TFile>(file, fileSchema),
        ),
        error: response.error,
      };
    }

    return {
      result: undefined,
      error: response.error,
    };
  };

  UPDATE = async <TFile, TResponse = FileUploadServiceMessageType>(
    resource: FileStorageWriteResourceType<TFile>,
  ) => {
    const payload = FileUploadServiceBodySchema.parse({
      resourceName: resource.resourceName,
      resourcePath: resource.resourcePath,
      resourceContent: JSON.stringify(resource.resourceContent),
    });
    return this.db.UPDATE<FileUploadRequest, TResponse>("files", payload);
  };

  DELETE = async <TResponse = FileUploadServiceMessageType>(
    params: Required<FileUploadServiceParamType>,
  ) => {
    const validated = FileUploadServiceParamsSchema.extend({
      filename: z.string(),
    }).parse(params);

    return this.db.DELETE<TResponse>(
      `files/${encodeURIComponent(validated.folder)}/${encodeURIComponent(validated.filename)}`,
    );
  };
}
