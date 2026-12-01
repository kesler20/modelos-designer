import type { NodeConfig } from "@modelOS/entities";

/** Explicit selections win over the default table-width presentation setting. */
export function datasetOutputColumns(data: NodeConfig, threshold: number): string[] {
  const columns = Object.keys(data.dataset_columns ?? {});
  return (data.dataset_output_columns ?? (columns.length >= threshold ? [] : columns)).filter(column => columns.includes(column));
}

export function visibleOutputPorts(data: NodeConfig, threshold: number, connected: string[] = []): string[] {
  if (!data.dataset_columns || !data.dataset_matrix_port) return Object.keys(data.output_schema ?? {});
  const columns = datasetOutputColumns(data, threshold);
  const matrix = Object.keys(data.dataset_columns).length >= threshold || columns.length < Object.keys(data.dataset_columns).length;
  return Object.keys(data.output_schema ?? {}).filter(port => connected.includes(port) || columns.includes(port) || matrix && port === data.dataset_matrix_port);
}
