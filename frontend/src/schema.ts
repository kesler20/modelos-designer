import { z } from 'zod';

export const QualityofServiceSchema = z.enum(['0', '1', '2']);
export type QualityofService = z.infer<typeof QualityofServiceSchema>;

export const MlFlowModelVersionSchema = z.object({
  aliases: z.array(z.string()),
  creation_timestamp: z.number(),
  current_stage: z.string(),
  description: z.string(),
  last_updated_timestamp: z.number(),
  name: z.string(),
  run_id: z.string(),
  run_link: z.string(),
  source: z.string(),
  status: z.string(),
  status_message: z.string(),
  tags: z.record(z.string(), z.any()),
  user_id: z.string(),
  version: z.string(),
});
export type MlFlowModelVersion = z.infer<typeof MlFlowModelVersionSchema>;

export const MLflowModelSchema = z.object({
  flavors: z.record(z.string(), z.any()),
  mlflow_version: z.string(),
  model_size_bytes: z.number(),
  model_uuid: z.string(),
  run_id: z.string(),
  saved_input_example_info: z.record(z.string(), z.any()),
  signature: z.record(z.string(), z.any()),
  utc_time_created: z.string(),
});
export type MLflowModel = z.infer<typeof MLflowModelSchema>;

export const MLflowPyFuncModelSchema = z.object({
  metadata: z.any(),
});
export type MLflowPyFuncModel = z.infer<typeof MLflowPyFuncModelSchema>;

export const RedisTimeSeriesResponseSchema = z.object({
  timestamp: z.number(),
  value: z.number(),
  key: z.string(),
});
export type RedisTimeSeriesResponse = z.infer<typeof RedisTimeSeriesResponseSchema>;

export const MQTTMessageSchema = z.object({
  timestamp: z.number(),
  state: z.boolean(),
  dup: z.boolean(),
  mid: z.boolean(),
  topic: z.string(),
  payload: z.any(),
  qos: z.any(),
  retain: z.boolean(),
});
export type MQTTMessage = z.infer<typeof MQTTMessageSchema>;

export const PrefectDeploymentServiceSchema = z.object({
  flow: z.any(),
  schedule: z.any().optional(),
  parameters: z.record(z.string(), z.any()).optional(),
});
export type PrefectDeploymentService = z.infer<typeof PrefectDeploymentServiceSchema>;

export const TaskRunRecordSchema = z.object({
  task_name: z.string(),
  task_run: z.any(),
});
export type TaskRunRecord = z.infer<typeof TaskRunRecordSchema>;

export const UpstreamTaskSchema = z.object({
  param_name: z.string(),
  upstream_task: z.any(),
});
export type UpstreamTask = z.infer<typeof UpstreamTaskSchema>;

export const ReactFlowPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});
export type ReactFlowPosition = z.infer<typeof ReactFlowPositionSchema>;

export const ReactFlowNodeSchema = z.object({
  id: z.string(),
  type: z.string(),
  position: z.any(),
  data: z.any(),
  sourcePosition: z.string().optional(),
  targetPosition: z.string().optional(),
  width: z.number(),
  height: z.number(),
  selected: z.boolean().optional(),
  positionAbsolute: z.any().optional(),
  dragging: z.boolean().optional(),
});
export type ReactFlowNode = z.infer<typeof ReactFlowNodeSchema>;

export const ReactFlowEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  sourceHandle: z.string(),
  targetHandle: z.string(),
  type: z.string().optional(),
  animated: z.boolean().optional(),
  style: z.record(z.string(), z.any()).optional(),
});
export type ReactFlowEdge = z.infer<typeof ReactFlowEdgeSchema>;

export const ReactFlowCanvasSchema = z.object({
  workflow_id: z.string().optional(),
  workflow_script: z.string().optional(),
  name: z.string(),
  version: z.number(),
  nodes: z.array(z.any()),
  edges: z.array(z.any()),
}).passthrough();
export type ReactFlowCanvas = z.infer<typeof ReactFlowCanvasSchema>;

export const S3StreamingBodySchema = z.object({
  _data: z.any().optional(),
});
export type S3StreamingBody = z.infer<typeof S3StreamingBodySchema>;

export const S3GetObjectResponseSchema = z.object({
  Body: z.any().optional(),
  ContentType: z.string().optional(),
  ContentLength: z.number().optional(),
  ETag: z.string().optional(),
  Metadata: z.record(z.string(), z.any()).optional(),
});
export type S3GetObjectResponse = z.infer<typeof S3GetObjectResponseSchema>;

export const S3PutObjectResponseSchema = z.object({
  ETag: z.string().optional(),
  VersionId: z.string().optional(),
});
export type S3PutObjectResponse = z.infer<typeof S3PutObjectResponseSchema>;

export const S3DeleteObjectResponseSchema = z.object({
  DeleteMarker: z.boolean().optional(),
  VersionId: z.string().optional(),
  RequestCharged: z.string().optional(),
});
export type S3DeleteObjectResponse = z.infer<typeof S3DeleteObjectResponseSchema>;

export const S3ObjectSchema = z.object({
  bucket_name: z.string(),
  key: z.string(),
});
export type S3Object = z.infer<typeof S3ObjectSchema>;

export const S3BucketSchema = z.object({
  name: z.string(),
});
export type S3Bucket = z.infer<typeof S3BucketSchema>;

export const S3ClientExceptionsSchema = z.object({
  NoSuchKey: z.any().optional(),
});
export type S3ClientExceptions = z.infer<typeof S3ClientExceptionsSchema>;

export const S3HeadBucketResponseSchema = z.object({
  BucketRegion: z.string().optional(),
  ResponseMetadata: z.record(z.string(), z.any()).optional(),
});
export type S3HeadBucketResponse = z.infer<typeof S3HeadBucketResponseSchema>;

export const S3ClientSchema = z.object({
  exceptions: z.any().optional(),
});
export type S3Client = z.infer<typeof S3ClientSchema>;

export const S3ResourceMetaSchema = z.object({
  client: z.any().optional(),
});
export type S3ResourceMeta = z.infer<typeof S3ResourceMetaSchema>;

export const S3ServiceResourceSchema = z.object({
  meta: z.any().optional(),
});
export type S3ServiceResource = z.infer<typeof S3ServiceResourceSchema>;
