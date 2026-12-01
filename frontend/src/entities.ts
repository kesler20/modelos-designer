import { z } from 'zod';

export const EvaluationMetricSchema = z.enum(['accuracy', 'r2', 'mse', 'mae']);
export type EvaluationMetric = z.infer<typeof EvaluationMetricSchema>;

export const DataArtifactSchema = z.object({
  data: z.any(),
  artifact_name: z.string(),
});
export type DataArtifact = z.infer<typeof DataArtifactSchema>;

export const RunEvaluationSchema = z.object({
  run_id: z.string(),
  run_name: z.string(),
  metrics: z.record(z.string(), z.any()).optional(),
  kpi: z.number().optional(),
});
export type RunEvaluation = z.infer<typeof RunEvaluationSchema>;

export const RunMetadataSchema = z.object({
  run_id: z.string(),
  run_name: z.string(),
  metrics: z.record(z.string(), z.any()).optional(),
  kpi: z.number().optional(),
  run_timestamp: z.number(),
  run_duration: z.number(),
  model_type: z.any(),
  input_example: z.any(),
  output_example: z.any(),
  params: z.record(z.string(), z.any()),
  source_code_path: z.string().optional(),
  commit_hash: z.string().optional(),
  artifact_location: z.string().optional(),
  run_author: z.string().optional(),
  objective_function: z.record(z.string(), z.any()).optional(),
});
export type RunMetadata = z.infer<typeof RunMetadataSchema>;

export const RunSchema = z.object({
  run_name: z.string(),
  params: z.record(z.string(), z.any()),
  model_type: z.any(),
  evaluate: z.any(),
  input_example: z.any(),
  data_artifacts: z.array(z.any()).optional(),
  objective_function: z.record(z.string(), z.any()).optional(),
  custom_objective_function: z.any().optional(),
  source_code_path: z.string().optional(),
});
export type Run = z.infer<typeof RunSchema>;

export const DeploymentEvaluationSchema = z.object({
  evaluate: z.any(),
  model_name: z.string(),
  input_mean_threshold: z.number(),
  output_mean_threshold: z.number(),
  input_stds_threshold: z.number(),
  output_stds_threshold: z.number(),
  kpi_threshold: z.number(),
  metrics_threshold: z.record(z.string(), z.any()),
  get_input_data: z.any(),
  get_output_data: z.any(),
  get_ground_truth: z.any(),
  version: z.number().optional(),
  custom_objective_function: z.any().optional(),
});
export type DeploymentEvaluation = z.infer<typeof DeploymentEvaluationSchema>;

export const DAGConfigSchema = z.object({
  flow_name: z.string(),
  model: z.string(),
  model_params: z.record(z.string(), z.any()).optional(),
  dataset_path: z.string(),
  target_column: z.string().optional(),
  test_size: z.number().optional(),
  random_state: z.number().optional(),
  evaluation_metric: z.any().optional(),
});
export type DAGConfig = z.infer<typeof DAGConfigSchema>;

export const NodeConfigSchema = z.object({
  package_id: z.string().optional(),
  package_labels: z.object({ inputs: z.record(z.string()), outputs: z.record(z.string()) }).optional(),
  dataset_columns: z.record(z.any()).optional(),
  dataset_column_order: z.array(z.string()).optional(),
  dataset_matrix_port: z.string().optional(),
  dataset_rows: z.number().int().nonnegative().optional(),
  dataset_output_columns: z.array(z.string()).optional(),
  content: z.any().optional(),
  values: z.record(z.array(z.any())).optional(),
  display_names: z.object({
    inputs: z.record(z.string()).optional(),
    config: z.record(z.string()).optional(),
    outputs: z.record(z.string()).optional(),
  }).optional(),
  config_schema: z.record(z.string(), z.any()).optional(),
  execution: z.any().optional(),
  configs: z.record(z.string(), z.any()).optional(),
  namespace: z.string().optional(),
  definition_id: z.string().optional(),
  id: z.string(),
  name: z.string(),
  src: z.string(),
  switched_on: z.boolean().optional(),
  node_type: z.any().optional(),
  input_schema: z.record(z.string(), z.any()).optional(),
  output_schema: z.record(z.string(), z.any()).optional(),
  config: z.record(z.string(), z.any()).optional(),
});
export type NodeConfig = z.infer<typeof NodeConfigSchema>;

export const EdgeConfigSchema = z.object({
  from_node: z.string().optional(),
  to_node: z.string().optional(),
  from_output_param: z.string(),
  to_input_param: z.string(),
});
export type EdgeConfig = z.infer<typeof EdgeConfigSchema>;

export const PipelineConfigSchema = z.object({
  flow_name: z.string(),
  nodes: z.array(z.any()),
  edges: z.array(z.any()),
});
export type PipelineConfig = z.infer<typeof PipelineConfigSchema>;
