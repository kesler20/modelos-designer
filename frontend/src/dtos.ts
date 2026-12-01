import { z } from 'zod';

export const FileUploadRequestSchema = z.object({
  resourceName: z.string(),
  resourcePath: z.string(),
  resourceContent: z.string(),
});
export type FileUploadRequest = z.infer<typeof FileUploadRequestSchema>;

export const OperationResponseSchema = z.object({
  message: z.string(),
});
export type OperationResponse = z.infer<typeof OperationResponseSchema>;

export const FileReadResponseSchema = z.object({
  content: z.any(),
});
export type FileReadResponse = z.infer<typeof FileReadResponseSchema>;

export const SyncNodeRegistryRequestSchema = z.object({
  root_folder: z.string(),
});
export type SyncNodeRegistryRequest = z.infer<typeof SyncNodeRegistryRequestSchema>;

export const CreateNodeFromFileRequestSchema = z.object({
  file_upload: z.any(),
  root_folder: z.string(),
});
export type CreateNodeFromFileRequest = z.infer<typeof CreateNodeFromFileRequestSchema>;

export const CreateNodeResponseSchema = z.object({
  new_node: z.any(),
});
export type CreateNodeResponse = z.infer<typeof CreateNodeResponseSchema>;

export const ExecuteCanvasRequestSchema = z.object({
  canvas: z.any(),
});
export type ExecuteCanvasRequest = z.infer<typeof ExecuteCanvasRequestSchema>;

export const ExecuteCanvasResponseSchema = z.object({
  status: z.string(),
  result_values: z.record(z.string(), z.any()),
  message: z.string(),
});
export type ExecuteCanvasResponse = z.infer<typeof ExecuteCanvasResponseSchema>;

export const FetchTraceDataRequestSchema = z.object({
  source_id: z.string(),
  source_type: z.enum(["canvas", "dataset"]),
  canvas: z.any().optional(),
});
export type FetchTraceDataRequest = z.infer<typeof FetchTraceDataRequestSchema>;

export const FetchTraceDataResponseSchema = z.object({
  source_id: z.string(),
  columns: z.record(z.string(), z.array(z.any())),
  message: z.string(),
});
export type FetchTraceDataResponse = z.infer<typeof FetchTraceDataResponseSchema>;
