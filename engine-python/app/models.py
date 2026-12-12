from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class ServiceNode(BaseModel):
    service: str
    layer: Literal["edge", "core", "worker", "data"]
    x: float
    y: float
    rps: float
    error_rate_pct: float
    p50_ms: float
    p95_ms: float
    p99_ms: float
    saturation_pct: float
    status: Literal["HEALTHY", "DEGRADED", "CRITICAL"]


class ServiceEdge(BaseModel):
    source: str
    target: str
    rps: float
    error_rate_pct: float
    p99_ms: float
    status: Literal["HEALTHY", "DEGRADED", "CRITICAL"]


class TimeSeriesMetricPoint(BaseModel):
    minute_label: str
    gateway_p99_ms: float
    checkout_p99_ms: float
    error_rate_pct: float
    rps: float


class TopologySnapshotResponse(BaseModel):
    active_chaos_scenario: str
    active_chaos_target: str | None = None
    overall_status: Literal["HEALTHY", "DEGRADED", "CRITICAL"]
    timestamp: str
    compute_ms: float
    nodes: list[ServiceNode]
    edges: list[ServiceEdge]
    timeseries: list[TimeSeriesMetricPoint]


ChaosScenarioType = Literal[
    "recover_all",
    "db_pool_exhaustion",
    "redis_latency_spike",
    "payment_gateway_502",
    "cpu_throttling",
]


class ChaosInjectRequest(BaseModel):
    scenario: ChaosScenarioType


class ChaosInjectResponse(BaseModel):
    scenario: str
    target_service: str | None = None
    affected_services: list[str]
    suggested_incident_title: str
    severity: Literal["SEV-1", "SEV-2", "SEV-3"]
    root_cause_hint: str
    generated_spans: int
    generated_logs: int


class TraceSpanItem(BaseModel):
    trace_id: str
    span_id: str
    parent_span_id: str | None = None
    service: str
    operation: str
    start_offset_ms: float
    duration_ms: float
    status_code: int
    status: Literal["OK", "ERROR"]
    error_message: str | None = None
    timestamp: str


class TraceListResponse(BaseModel):
    traces: list[TraceSpanItem]
    selected_trace_id: str
    waterfall_spans: list[TraceSpanItem]


class SqlLogQueryRequest(BaseModel):
    sql: str = Field(min_length=8, max_length=2000)


class SqlLogQueryResponse(BaseModel):
    validated_sql: str
    columns: list[str]
    rows: list[dict[str, Any]]
    row_count: int
    truncated: bool
    query_ms: float


class SqlVerifyResponse(BaseModel):
    allowed: bool
    reason: str
    sanitized_sql: str | None = None


class AnalyzeIncidentRequest(BaseModel):
    incident_id: int = 1
    title: str
    target_service: str = "postgres-primary"
    severity: str = "SEV-1"
    description: str = ""
    question: str | None = Field(default=None, max_length=500)
    byok_api_key: str | None = None
    byok_model: str | None = None


class ServiceAnomalyMetric(BaseModel):
    service: str
    baseline_p99_ms: float
    current_p99_ms: float
    z_score: float
    error_rate_pct: float


class ConfigPatchSuggestion(BaseModel):
    title: str
    target_file: str
    diff: str


class AnalyzeIncidentResponse(BaseModel):
    incident_id: int
    root_cause_service: str
    causal_chain: list[str]
    blast_radius: list[str]
    confidence_pct: int
    source: Literal["openrouter_free", "openrouter_byok", "deterministic_sre_correlator"]
    summary: str
    question: str | None = None
    answer: str
    suggested_sql: str
    config_patch: ConfigPatchSuggestion
    anomalies: list[ServiceAnomalyMetric]
    evidence_trace_ids: list[str]
    evidence_log_samples: list[str]
    recommended_mitigations: list[str]
    postmortem_markdown: str
    analyze_ms: float


class ExplainSpanRequest(BaseModel):
    trace_id: str = Field(min_length=3, max_length=64)
    span_id: str = Field(min_length=3, max_length=80)
    byok_api_key: str | None = None
    byok_model: str | None = None


class ExplainSpanResponse(BaseModel):
    trace_id: str
    span_id: str
    service: str
    share_of_trace_pct: float
    source: str
    explanation: str
    suggested_sql: str


class ExplainLogsRequest(BaseModel):
    sql: str = Field(min_length=8, max_length=2000)
    row_count: int = Field(ge=0, le=500)
    sample_rows: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    byok_api_key: str | None = None
    byok_model: str | None = None


class ExplainLogsResponse(BaseModel):
    ai_status: str = "unavailable"
    source: str
    summary: str
    next_sql: str


class OtlpSpanIngestRequest(BaseModel):
    service: str = Field(min_length=2, max_length=64)
    operation: str = Field(min_length=2, max_length=120)
    duration_ms: float = Field(ge=0.5, le=30000.0)
    status_code: int = Field(ge=100, le=599)
    error_message: str | None = Field(default=None, max_length=280)


class OtlpSpanIngestResponse(BaseModel):
    trace_id: str
    span_id: str
    service: str
    indexed_total_spans: int
    status: str


class IncidentExportItem(BaseModel):
    id: int
    title: str
    severity: str
    status: str
    root_service: str
    mttr_seconds: int | None = None
    summary: str | None = None
