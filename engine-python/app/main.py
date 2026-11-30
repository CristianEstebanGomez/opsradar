from __future__ import annotations

from functools import lru_cache

from fastapi import FastAPI, Header, HTTPException, Query, Request, Response
from prometheus_fastapi_instrumentator import Instrumentator

from app.config import Settings, get_settings
from app.models import (
    AnalyzeIncidentRequest,
    AnalyzeIncidentResponse,
    ChaosInjectRequest,
    ChaosInjectResponse,
    ExplainLogsRequest,
    ExplainLogsResponse,
    ExplainSpanRequest,
    ExplainSpanResponse,
    IncidentExportItem,
    OtlpSpanIngestRequest,
    OtlpSpanIngestResponse,
    SqlLogQueryRequest,
    SqlLogQueryResponse,
    SqlVerifyResponse,
    TopologySnapshotResponse,
    TraceListResponse,
)
from app.services.ai_commander import AiCommanderService
from app.services.otel_mesh import OtelMeshService
from app.services.sql_sandbox import execute_sandboxed_duckdb, validate_safe_sql

app = FastAPI(
    title="OpsRadar AI Telemetry Engine",
    version="0.1.0",
    description="OpenTelemetry mesh, Chaos fault injector, DuckDB sqlglot log sandbox & AI Incident Commander",
)
Instrumentator().instrument(app).expose(app, include_in_schema=False)


@lru_cache
def get_mesh() -> OtelMeshService:
    return OtelMeshService()


@lru_cache
def get_commander() -> AiCommanderService:
    settings: Settings = get_settings()
    return AiCommanderService(settings=settings, mesh=get_mesh())


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "UP", "service": "opsradar-engine"}


@app.get("/topology", response_model=TopologySnapshotResponse)
def get_topology() -> TopologySnapshotResponse:
    return get_mesh().get_topology_snapshot()


@app.post("/chaos/inject", response_model=ChaosInjectResponse)
def inject_chaos(req: ChaosInjectRequest) -> ChaosInjectResponse:
    return get_mesh().inject_chaos(req.scenario)


@app.get("/traces", response_model=TraceListResponse)
def get_traces(
    trace_id: str | None = Query(default=None),
    service: str | None = Query(default=None),
) -> TraceListResponse:
    return get_mesh().get_traces(trace_id=trace_id, service=service)


@app.post("/logs/sql", response_model=SqlLogQueryResponse)
def query_logs_sql(req: SqlLogQueryRequest) -> SqlLogQueryResponse:
    s = get_settings()
    try:
        validated_sql, cols, rows, truncated, elapsed = execute_sandboxed_duckdb(
            req.sql,
            tables=get_mesh().get_sql_tables(),
            memory_limit=s.duckdb_memory_limit,
            timeout_sec=s.duckdb_timeout_sec,
            max_rows=s.duckdb_max_rows,
        )
        return SqlLogQueryResponse(
            validated_sql=validated_sql,
            columns=cols,
            rows=rows,
            row_count=len(rows),
            truncated=truncated,
            query_ms=elapsed,
        )
    except TimeoutError as exc:
        raise HTTPException(status_code=408, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"DuckDB execution error: {exc}") from exc


@app.post("/logs/sql/verify", response_model=SqlVerifyResponse)
def verify_logs_sql(req: SqlLogQueryRequest) -> SqlVerifyResponse:
    s = get_settings()
    try:
        sanitized = validate_safe_sql(req.sql, max_rows=s.duckdb_max_rows)
        return SqlVerifyResponse(allowed=True, reason="Valid read-only SELECT AST.", sanitized_sql=sanitized)
    except ValueError as exc:
        return SqlVerifyResponse(allowed=False, reason=str(exc), sanitized_sql=None)


@app.post("/incidents/analyze", response_model=AnalyzeIncidentResponse)
async def analyze_incident(
    req: AnalyzeIncidentRequest,
    request: Request,
    x_openrouter_key: str | None = Header(default=None),
) -> AnalyzeIncidentResponse:
    if x_openrouter_key and not req.byok_api_key:
        req.byok_api_key = x_openrouter_key
    ip = request.client.host if request.client else "local"
    return await get_commander().analyze_incident(req, client_ip=ip)


@app.post("/traces/explain", response_model=ExplainSpanResponse)
async def explain_span(
    req: ExplainSpanRequest,
    request: Request,
    x_openrouter_key: str | None = Header(default=None),
) -> ExplainSpanResponse:
    if x_openrouter_key and not req.byok_api_key:
        req.byok_api_key = x_openrouter_key
    ip = request.client.host if request.client else "local"
    return await get_commander().explain_span(req, client_ip=ip)


@app.post("/logs/explain", response_model=ExplainLogsResponse)
async def explain_logs(
    req: ExplainLogsRequest,
    request: Request,
    x_openrouter_key: str | None = Header(default=None),
) -> ExplainLogsResponse:
    if x_openrouter_key and not req.byok_api_key:
        req.byok_api_key = x_openrouter_key
    ip = request.client.host if request.client else "local"
    return await get_commander().explain_logs(req, client_ip=ip)


@app.post("/ingest/span", response_model=OtlpSpanIngestResponse)
def ingest_span(req: OtlpSpanIngestRequest) -> OtlpSpanIngestResponse:
    return get_mesh().ingest_custom_span(req)


@app.post("/export/incidents.csv")
def export_incidents_csv(items: list[IncidentExportItem]) -> Response:
    csv_bytes = get_mesh().export_incidents_csv(items)
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="opsradar_incidents.csv"'},
    )
