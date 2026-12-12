export interface ServiceNode {
  service: string;
  layer: string;
  x: number;
  y: number;
  rps: number;
  error_rate_pct: number;
  p50_ms: number;
  p95_ms: number;
  p99_ms: number;
  saturation_pct: number;
  status: 'HEALTHY' | 'DEGRADED' | 'CRITICAL';
}

export interface ServiceEdge {
  source: string;
  target: string;
  rps: number;
  error_rate_pct: number;
  p99_ms: number;
  status: 'HEALTHY' | 'DEGRADED' | 'CRITICAL';
}

export interface TimeSeriesMetricPoint {
  minute_label: string;
  gateway_p99_ms: number;
  checkout_p99_ms: number;
  error_rate_pct: number;
  rps: number;
}

export interface TopologySnapshotResponse {
  active_chaos_scenario: string;
  active_chaos_target: string | null;
  overall_status: 'HEALTHY' | 'DEGRADED' | 'CRITICAL';
  timestamp: string;
  compute_ms: number;
  nodes: ServiceNode[];
  edges: ServiceEdge[];
  timeseries: TimeSeriesMetricPoint[];
}

export interface ChaosInjectResponse {
  scenario: string;
  target_service: string | null;
  affected_services: string[];
  suggested_incident_title: string;
  severity: string;
  root_cause_hint: string;
  generated_spans: number;
  generated_logs: number;
}

export interface IncidentView {
  id: number;
  title: string;
  severity: string;
  status: 'OPEN' | 'MITIGATED' | 'RESOLVED';
  rootService: string;
  scenario: string;
  summary: string | null;
  commanderUsername: string;
  mttrSeconds: number | null;
  openedAt: string;
  resolvedAt: string | null;
}

export interface ChaosActionResponse {
  engineResult: ChaosInjectResponse;
  openedIncident: IncidentView | null;
}

export interface TraceSpanItem {
  trace_id: string;
  span_id: string;
  parent_span_id: string | null;
  service: string;
  operation: string;
  start_offset_ms: number;
  duration_ms: number;
  status_code: number;
  status: 'OK' | 'ERROR';
  error_message: string | null;
  timestamp: string;
}

export interface TraceListResponse {
  traces: TraceSpanItem[];
  selected_trace_id: string;
  waterfall_spans: TraceSpanItem[];
}

export interface SqlLogQueryResponse {
  validated_sql: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  row_count: number;
  truncated: boolean;
  query_ms: number;
}

export interface SqlVerifyResponse {
  allowed: boolean;
  reason: string;
  sanitized_sql: string | null;
}

export interface ServiceAnomalyMetric {
  service: string;
  baseline_p99_ms: number;
  current_p99_ms: number;
  z_score: number;
  error_rate_pct: number;
}

export interface ConfigPatchSuggestion {
  title: string;
  target_file: string;
  diff: string;
}

export interface AnalyzeIncidentResponse {
  incident_id: number;
  root_cause_service: string;
  causal_chain: string[];
  blast_radius: string[];
  confidence_pct: number;
  source: string;
  summary: string;
  question: string | null;
  answer: string;
  suggested_sql: string;
  config_patch: ConfigPatchSuggestion;
  anomalies: ServiceAnomalyMetric[];
  evidence_trace_ids: string[];
  evidence_log_samples: string[];
  recommended_mitigations: string[];
  postmortem_markdown: string;
  analyze_ms: number;
}

export interface ExplainSpanResponse {
  trace_id: string;
  span_id: string;
  service: string;
  share_of_trace_pct: number;
  source: string;
  explanation: string;
  suggested_sql: string;
}

export interface ExplainLogsResponse {
  ai_status?: 'answered' | 'daily_quota_exhausted' | 'provider_rate_limited' | 'unavailable';
  source: string;
  summary: string;
  next_sql: string;
}

export interface SloDefinitionView {
  id: number;
  serviceName: string;
  availabilityTargetPct: number;
  latencyP99BudgetMs: number;
  errorBudgetMinutes30d: number;
  ownerTeam: string;
}

export interface OtlpSpanIngestResponse {
  trace_id: string;
  span_id: string;
  service: string;
  indexed_total_spans: number;
  status: string;
}

export interface DemoTokenResponse {
  token: string;
  username: string;
  role: string;
  expiresInSeconds: number;
}

export interface GraphqlTimelineEvent {
  actor: string;
  eventType: string;
  message: string;
}

export interface GraphqlIncidentItem {
  id: string;
  title: string;
  severity: string;
  status: string;
  rootService: string;
  timelineEvents: GraphqlTimelineEvent[];
}
