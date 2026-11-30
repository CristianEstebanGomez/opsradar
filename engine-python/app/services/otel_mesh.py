from __future__ import annotations

import csv
import io
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import numpy as np
import polars as pl
import pyarrow as pa

from app.models import (
    ChaosInjectResponse,
    ChaosScenarioType,
    IncidentExportItem,
    OtlpSpanIngestRequest,
    OtlpSpanIngestResponse,
    ServiceAnomalyMetric,
    ServiceEdge,
    ServiceNode,
    TimeSeriesMetricPoint,
    TopologySnapshotResponse,
    TraceListResponse,
    TraceSpanItem,
)

_FORMULA_PREFIXES: tuple[str, ...] = ("=", "+", "-", "@", "\t", "\r")


def sanitize_csv_cell(val: Any) -> str:
    """Escape CWE-1236 formula characters in exported CSV values."""
    if val is None:
        return ""
    s = str(val)
    if s.startswith(_FORMULA_PREFIXES):
        return "'" + s
    return s


# Fixed 6-service microservice mesh coordinates for the Topology Canvas Radar
_SERVICE_LAYOUT: dict[str, dict[str, Any]] = {
    "api-gateway": {
        "layer": "edge",
        "x": 0.12,
        "y": 0.50,
        "base_rps": 1480.0,
        "base_p50": 14.0,
        "base_p95": 42.0,
        "base_p99": 78.0,
        "base_err": 0.12,
        "base_sat": 34.0,
    },
    "auth-service": {
        "layer": "core",
        "x": 0.40,
        "y": 0.22,
        "base_rps": 610.0,
        "base_p50": 9.0,
        "base_p95": 24.0,
        "base_p99": 44.0,
        "base_err": 0.08,
        "base_sat": 29.0,
    },
    "checkout-api": {
        "layer": "core",
        "x": 0.42,
        "y": 0.72,
        "base_rps": 870.0,
        "base_p50": 28.0,
        "base_p95": 86.0,
        "base_p99": 142.0,
        "base_err": 0.18,
        "base_sat": 46.0,
    },
    "payment-worker": {
        "layer": "worker",
        "x": 0.68,
        "y": 0.74,
        "base_rps": 420.0,
        "base_p50": 35.0,
        "base_p95": 110.0,
        "base_p99": 195.0,
        "base_err": 0.22,
        "base_sat": 52.0,
    },
    "redis-cache": {
        "layer": "data",
        "x": 0.72,
        "y": 0.22,
        "base_rps": 2940.0,
        "base_p50": 1.8,
        "base_p95": 4.9,
        "base_p99": 9.4,
        "base_err": 0.01,
        "base_sat": 22.0,
    },
    "postgres-primary": {
        "layer": "data",
        "x": 0.89,
        "y": 0.56,
        "base_rps": 1190.0,
        "base_p50": 6.5,
        "base_p95": 22.0,
        "base_p99": 48.0,
        "base_err": 0.03,
        "base_sat": 41.0,
    },
}

_MESH_EDGES: list[tuple[str, str, float]] = [
    ("api-gateway", "auth-service", 0.42),
    ("api-gateway", "checkout-api", 0.58),
    ("auth-service", "redis-cache", 0.90),
    ("checkout-api", "redis-cache", 0.65),
    ("checkout-api", "payment-worker", 0.50),
    ("checkout-api", "postgres-primary", 0.45),
    ("payment-worker", "postgres-primary", 0.95),
]

_CHAOS_PROFILES: dict[str, dict[str, Any]] = {
    "db_pool_exhaustion": {
        "target": "postgres-primary",
        "severity": "SEV-1",
        "title": "SEV-1: Hikari Connection Pool Exhaustion on postgres-primary",
        "hint": "Pool saturated (100/100 active) causing timeout cascade across payment-worker and checkout-api.",
        "impacts": {
            "postgres-primary": {"lat_mult": 14.5, "err_add": 11.8, "sat_add": 57.0},
            "payment-worker": {"lat_mult": 7.8, "err_add": 9.4, "sat_add": 41.0},
            "checkout-api": {"lat_mult": 5.4, "err_add": 7.6, "sat_add": 38.0},
            "api-gateway": {"lat_mult": 3.9, "err_add": 4.9, "sat_add": 29.0},
        },
        "error_op": "SELECT FOR UPDATE order_ledger",
        "error_msg": "FATAL: remaining connection slots exhausted (pool_timeout=3000ms)",
    },
    "redis_latency_spike": {
        "target": "redis-cache",
        "severity": "SEV-2",
        "title": "SEV-2: Redis Cache Eviction Stall & Auth P99 Spike",
        "hint": "Memory fragmentation + synchronous BGSAVE blocking GET session tokens on redis-cache.",
        "impacts": {
            "redis-cache": {"lat_mult": 22.0, "err_add": 3.4, "sat_add": 69.0},
            "auth-service": {"lat_mult": 6.5, "err_add": 4.2, "sat_add": 48.0},
            "checkout-api": {"lat_mult": 2.8, "err_add": 2.1, "sat_add": 24.0},
            "api-gateway": {"lat_mult": 3.2, "err_add": 2.8, "sat_add": 25.0},
        },
        "error_op": "GET session:jwt_revocation",
        "error_msg": "RedisTimeoutException: command timed out after 450ms waiting for fork lock",
    },
    "payment_gateway_502": {
        "target": "payment-worker",
        "severity": "SEV-1",
        "title": "SEV-1: Upstream Card Acquirer 502 Bad Gateway Retry Storm",
        "hint": "Acquirer TLS handshake failures triggering synchronous retry amplification in payment-worker.",
        "impacts": {
            "payment-worker": {"lat_mult": 8.2, "err_add": 18.5, "sat_add": 44.0},
            "checkout-api": {"lat_mult": 4.6, "err_add": 12.2, "sat_add": 36.0},
            "api-gateway": {"lat_mult": 3.1, "err_add": 6.9, "sat_add": 24.0},
        },
        "error_op": "POST /acquirer/v3/authorize",
        "error_msg": "Http502BadGateway: Upstream Stripe/Adyen acquirer socket reset during retry #3",
    },
    "cpu_throttling": {
        "target": "checkout-api",
        "severity": "SEV-2",
        "title": "SEV-2: CFS CPU Throttling on checkout-api Pods (v2.14.3)",
        "hint": "Post-deploy v2.14.3 tight regex validation saturating 500m CPU quota on checkout-api pods.",
        "impacts": {
            "checkout-api": {"lat_mult": 6.8, "err_add": 5.5, "sat_add": 52.0},
            "api-gateway": {"lat_mult": 3.5, "err_add": 3.2, "sat_add": 28.0},
        },
        "error_op": "POST /api/checkout/validate-cart",
        "error_msg": "ContextDeadlineExceeded: thread blocked 1120ms waiting on cgroup CPU quota",
    },
}


_SPAN_SCHEMA: dict[str, pl.DataType] = {
    "trace_id": pl.String(),
    "span_id": pl.String(),
    "parent_span_id": pl.String(),
    "service": pl.String(),
    "operation": pl.String(),
    "start_offset_ms": pl.Float64(),
    "duration_ms": pl.Float64(),
    "status_code": pl.Int64(),
    "status": pl.String(),
    "error_message": pl.String(),
    "timestamp": pl.String(),
}

_LOG_SCHEMA: dict[str, pl.DataType] = {
    "timestamp": pl.String(),
    "trace_id": pl.String(),
    "service": pl.String(),
    "level": pl.String(),
    "status_code": pl.Int64(),
    "latency_ms": pl.Float64(),
    "message": pl.String(),
}


class OtelMeshService:
    """In-memory telemetry generator, fault injector & DuckDB Arrow warehouse."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._scenario: str = "healthy"
        self._tick: int = 0
        self._rng = np.random.default_rng(42)
        self._spans: list[dict[str, Any]] = []
        self._logs: list[dict[str, Any]] = []
        self._arrow_tables: dict[str, pa.Table] | None = None
        self._seed_initial_telemetry()

    def _seed_initial_telemetry(self) -> None:
        now = datetime.now(UTC)
        # Generate 36 healthy baseline traces + historical failure signatures across services
        for idx in range(36):
            ts = (now - timedelta(minutes=30 - idx * 0.65)).isoformat()
            self._append_trace_tree(
                trace_id=f"tr_{1000 + idx:04x}a9f",
                ts=ts,
                scenario="healthy",
                rng_seed=idx + 1,
            )
        historical_scenarios = [
            ("redis_latency_spike", "rd", 2),
            ("payment_gateway_502", "pw", 2),
            ("cpu_throttling", "ck", 2),
            ("db_pool_exhaustion", "db", 3),
        ]
        seed_offset = 900
        for scen, tag, count in historical_scenarios:
            for idx in range(count):
                ts = (now - timedelta(minutes=12 - (seed_offset % 10))).isoformat()
                self._append_trace_tree(
                    trace_id=f"tr_{tag}{idx:02x}d1",
                    ts=ts,
                    scenario=scen,
                    rng_seed=seed_offset + idx,
                )
            seed_offset += 10

    def _append_trace_tree(self, trace_id: str, ts: str, scenario: str, rng_seed: int) -> None:
        r = np.random.default_rng(rng_seed)
        profile = _CHAOS_PROFILES.get(scenario)
        impacts = profile["impacts"] if profile else {}

        def _lat(svc: str, base: float) -> float:
            mult = impacts.get(svc, {}).get("lat_mult", 1.0)
            return round(float(base * mult * r.uniform(0.82, 1.24)), 2)

        def _is_err(svc: str) -> bool:
            err_pct = _SERVICE_LAYOUT[svc]["base_err"] + impacts.get(svc, {}).get("err_add", 0.0)
            return float(r.uniform(0, 100)) < max(err_pct * 3.0, 0.0) if scenario != "healthy" else False

        redis_auth_ms = _lat("redis-cache", 3.2)
        auth_ms = round(redis_auth_ms + _lat("auth-service", 11.5), 2)
        pg_chk_ms = _lat("postgres-primary", 14.0)
        pg_pay_ms = _lat("postgres-primary", 18.0)
        pay_ms = round(pg_pay_ms + _lat("payment-worker", 48.0), 2)
        chk_ms = round(auth_ms * 0.1 + pg_chk_ms + pay_ms + _lat("checkout-api", 24.0), 2)
        gw_ms = round(auth_ms + chk_ms + 9.0, 2)

        err_target = profile["target"] if profile else None
        is_cascade = profile is not None

        spans = [
            ("sp1", None, "api-gateway", "POST /v1/orders/checkout", 0.0, gw_ms, "api-gateway" in impacts),
            ("sp2", "sp1", "auth-service", "POST /internal/verify-jwt", 2.0, auth_ms, "auth-service" in impacts),
            ("sp3", "sp2", "redis-cache", "GET session:token_state", 4.0, redis_auth_ms, "redis-cache" == err_target),
            ("sp4", "sp1", "checkout-api", "POST /checkout/commit", auth_ms + 3.0, chk_ms, "checkout-api" in impacts),
            (
                "sp5",
                "sp4",
                "postgres-primary",
                "SELECT inventory_lock",
                auth_ms + 8.0,
                pg_chk_ms,
                err_target == "postgres-primary",
            ),
            (
                "sp6",
                "sp4",
                "payment-worker",
                "POST /acquirer/authorize",
                auth_ms + pg_chk_ms + 10.0,
                pay_ms,
                "payment-worker" in impacts,
            ),
            (
                "sp7",
                "sp6",
                "postgres-primary",
                "INSERT ledger_tx",
                auth_ms + pg_chk_ms + 18.0,
                pg_pay_ms,
                err_target == "postgres-primary",
            ),
        ]

        for sp_suf, parent_suf, svc, op, off_ms, dur_ms, fail_flag in spans:
            fail = is_cascade and fail_flag and (r.random() < 0.85 or svc == err_target)
            code = 500 if (fail and svc != "payment-worker") else (502 if fail else 200)
            err_msg = profile["error_msg"] if (fail and profile) else None
            self._spans.append(
                {
                    "trace_id": trace_id,
                    "span_id": f"{trace_id}_{sp_suf}",
                    "parent_span_id": f"{trace_id}_{parent_suf}" if parent_suf else None,
                    "service": svc,
                    "operation": profile["error_op"] if (fail and svc == err_target and profile) else op,
                    "start_offset_ms": round(off_ms, 2),
                    "duration_ms": dur_ms,
                    "status_code": code,
                    "status": "ERROR" if fail else "OK",
                    "error_message": err_msg,
                    "timestamp": ts,
                }
            )
            level = "ERROR" if fail else ("WARN" if dur_ms > 280 else "INFO")
            msg = err_msg if fail and err_msg else f"{op} completed in {dur_ms:.1f}ms status={code}"
            self._logs.append(
                {
                    "timestamp": ts,
                    "trace_id": trace_id,
                    "service": svc,
                    "level": level,
                    "status_code": code,
                    "latency_ms": dur_ms,
                    "message": msg,
                }
            )
        # Keep memory tightly bounded at ~1800 spans / logs
        if len(self._spans) > 1800:
            self._spans = self._spans[-1200:]
        if len(self._logs) > 1800:
            self._logs = self._logs[-1200:]
        self._arrow_tables = None

    def get_sql_tables(self) -> dict[str, pa.Table]:
        with self._lock:
            if self._arrow_tables is None:
                self._arrow_tables = {
                    "otel_spans": pl.DataFrame(self._spans, schema=_SPAN_SCHEMA).to_arrow(),
                    "structured_logs": pl.DataFrame(self._logs, schema=_LOG_SCHEMA).to_arrow(),
                }
            return self._arrow_tables

    def get_topology_snapshot(self) -> TopologySnapshotResponse:
        t0 = time.perf_counter()
        with self._lock:
            self._tick += 1
            scenario = self._scenario
            tick = self._tick

        profile = _CHAOS_PROFILES.get(scenario)
        impacts = profile["impacts"] if profile else {}
        rng = np.random.default_rng(1000 + tick)

        nodes: list[ServiceNode] = []
        node_map: dict[str, ServiceNode] = {}
        for svc, meta in _SERVICE_LAYOUT.items():
            imp = impacts.get(svc, {})
            mult = float(imp.get("lat_mult", 1.0))
            err_add = float(imp.get("err_add", 0.0))
            sat_add = float(imp.get("sat_add", 0.0))

            jitter = float(rng.uniform(0.94, 1.06))
            rps = round(meta["base_rps"] * float(rng.uniform(0.96, 1.04)), 1)
            err = round(min(99.0, meta["base_err"] * jitter + err_add * float(rng.uniform(0.9, 1.1))), 2)
            p50 = round(meta["base_p50"] * mult * jitter, 1)
            p95 = round(meta["base_p95"] * mult * jitter, 1)
            p99 = round(meta["base_p99"] * mult * jitter, 1)
            sat = round(min(99.8, meta["base_sat"] * jitter + sat_add), 1)

            if err >= 3.0 or sat >= 90.0:
                status = "CRITICAL"
            elif err >= 0.6 or mult >= 2.0:
                status = "DEGRADED"
            else:
                status = "HEALTHY"
            node = ServiceNode(
                service=svc,
                layer=meta["layer"],
                x=meta["x"],
                y=meta["y"],
                rps=rps,
                error_rate_pct=err,
                p50_ms=p50,
                p95_ms=p95,
                p99_ms=p99,
                saturation_pct=sat,
                status=status,  # type: ignore[arg-type]
            )
            nodes.append(node)
            node_map[svc] = node

        edges: list[ServiceEdge] = []
        for src, tgt, ratio in _MESH_EDGES:
            tgt_node = node_map[tgt]
            edges.append(
                ServiceEdge(
                    source=src,
                    target=tgt,
                    rps=round(node_map[src].rps * ratio, 1),
                    error_rate_pct=tgt_node.error_rate_pct,
                    p99_ms=tgt_node.p99_ms,
                    status=tgt_node.status,
                )
            )

        overall = (
            "CRITICAL"
            if any(n.status == "CRITICAL" for n in nodes)
            else ("DEGRADED" if any(n.status == "DEGRADED" for n in nodes) else "HEALTHY")
        )

        # Build 12-point rolling 1-minute metric window
        now = datetime.now(UTC)
        timeseries: list[TimeSeriesMetricPoint] = []
        gw_now = node_map["api-gateway"].p99_ms
        chk_now = node_map["checkout-api"].p99_ms
        err_now = node_map["api-gateway"].error_rate_pct
        for m in range(11, -1, -1):
            is_recent = m <= 2 and scenario != "healthy"
            frac = 1.0 if is_recent else 0.0
            ts_lbl = (now - timedelta(minutes=m)).strftime("%H:%M")
            gw_val = round(78.0 + (gw_now - 78.0) * frac + float(rng.uniform(-4.0, 5.0)), 1)
            chk_val = round(142.0 + (chk_now - 142.0) * frac + float(rng.uniform(-6.0, 7.0)), 1)
            err_val = round(0.12 + (err_now - 0.12) * frac + float(rng.uniform(0.0, 0.06)), 2)
            timeseries.append(
                TimeSeriesMetricPoint(
                    minute_label=ts_lbl,
                    gateway_p99_ms=max(10.0, gw_val),
                    checkout_p99_ms=max(20.0, chk_val),
                    error_rate_pct=max(0.01, err_val),
                    rps=round(node_map["api-gateway"].rps + float(rng.uniform(-35, 35)), 1),
                )
            )

        return TopologySnapshotResponse(
            active_chaos_scenario=scenario,
            active_chaos_target=profile["target"] if profile else None,
            overall_status=overall,  # type: ignore[arg-type]
            timestamp=now.isoformat(),
            compute_ms=round((time.perf_counter() - t0) * 1000.0, 2),
            nodes=nodes,
            edges=edges,
            timeseries=timeseries,
        )

    def inject_chaos(self, scenario: ChaosScenarioType) -> ChaosInjectResponse:
        with self._lock:
            if scenario == "recover_all":
                self._scenario = "healthy"
                return ChaosInjectResponse(
                    scenario="recover_all",
                    target_service=None,
                    affected_services=[],
                    suggested_incident_title="System Recovered to Baseline SLOs",
                    severity="SEV-3",
                    root_cause_hint="All circuit breakers closed and downstream error rates returned below 0.2%.",
                    generated_spans=0,
                    generated_logs=0,
                )

            self._scenario = scenario
            profile = _CHAOS_PROFILES[scenario]
            now = datetime.now(UTC)
            before_sp = len(self._spans)
            before_lg = len(self._logs)
            for idx in range(5):
                tr_id = f"tr_{uuid.uuid4().hex[:7]}"
                self._append_trace_tree(
                    trace_id=tr_id,
                    ts=(now + timedelta(milliseconds=idx * 120)).isoformat(),
                    scenario=scenario,
                    rng_seed=int(time.time() * 100) + idx,
                )
            return ChaosInjectResponse(
                scenario=scenario,
                target_service=profile["target"],
                affected_services=list(profile["impacts"].keys()),
                suggested_incident_title=profile["title"],
                severity=profile["severity"],
                root_cause_hint=profile["hint"],
                generated_spans=max(0, len(self._spans) - before_sp),
                generated_logs=max(0, len(self._logs) - before_lg),
            )

    def get_traces(self, trace_id: str | None = None, service: str | None = None) -> TraceListResponse:
        with self._lock:
            spans = list(self._spans)

        # If filtering by service, match root traces touching that service (prefer error traces)
        if service:
            matching_error_ids = {
                s["trace_id"] for s in spans if s["service"] == service and s["status"] == "ERROR"
            }
            matching_any_ids = matching_error_ids or {s["trace_id"] for s in spans if s["service"] == service}
            roots = [s for s in spans if s["parent_span_id"] is None and s["trace_id"] in matching_any_ids]
            if not roots:
                roots = [s for s in spans if s["service"] == service]
        else:
            roots = [s for s in spans if s["parent_span_id"] is None]
            if not roots:
                roots = spans

        recent_roots = list(reversed(roots[-25:]))

        sel_id = trace_id or (
            next((r["trace_id"] for r in recent_roots if r["status"] == "ERROR"), None)
            or (recent_roots[0]["trace_id"] if recent_roots else "")
        )
        waterfall = [s for s in spans if s["trace_id"] == sel_id]
        waterfall.sort(key=lambda s: float(s["start_offset_ms"]))

        return TraceListResponse(
            traces=[TraceSpanItem(**r) for r in recent_roots],
            selected_trace_id=sel_id,
            waterfall_spans=[TraceSpanItem(**w) for w in waterfall],
        )

    def compute_anomalies(self, target_service: str | None = None) -> list[ServiceAnomalyMetric]:
        snap = self.get_topology_snapshot()
        anomalies: list[ServiceAnomalyMetric] = []
        for n in snap.nodes:
            meta = _SERVICE_LAYOUT[n.service]
            base = float(meta["base_p99"])
            std = max(base * 0.14, 3.0)
            # If chaos currently healthy and investigating seeded DB incident, highlight postgres/checkout delta
            cur = n.p99_ms
            err = n.error_rate_pct
            if snap.active_chaos_scenario == "healthy" and target_service == n.service:
                cur = round(base * 9.5, 1)
                err = 7.4
            z = round((cur - base) / std, 2)
            anomalies.append(
                ServiceAnomalyMetric(
                    service=n.service,
                    baseline_p99_ms=base,
                    current_p99_ms=cur,
                    z_score=z,
                    error_rate_pct=err,
                )
            )
        anomalies.sort(key=lambda a: abs(a.z_score), reverse=True)
        return anomalies

    def ingest_custom_span(self, req: OtlpSpanIngestRequest) -> OtlpSpanIngestResponse:
        tr_id = f"tr_otlp_{uuid.uuid4().hex[:6]}"
        sp_id = f"{tr_id}_sp1"
        ts = datetime.now(UTC).isoformat()
        status = "ERROR" if req.status_code >= 500 else "OK"
        with self._lock:
            self._spans.append(
                {
                    "trace_id": tr_id,
                    "span_id": sp_id,
                    "parent_span_id": None,
                    "service": req.service,
                    "operation": req.operation,
                    "start_offset_ms": 0.0,
                    "duration_ms": round(req.duration_ms, 2),
                    "status_code": req.status_code,
                    "status": status,
                    "error_message": req.error_message,
                    "timestamp": ts,
                }
            )
            self._logs.append(
                {
                    "timestamp": ts,
                    "trace_id": tr_id,
                    "service": req.service,
                    "level": "ERROR" if status == "ERROR" else "INFO",
                    "status_code": req.status_code,
                    "latency_ms": round(req.duration_ms, 2),
                    "message": req.error_message or f"OTLP {req.operation} status={req.status_code}",
                }
            )
            self._arrow_tables = None
            total = len(self._spans)
        return OtlpSpanIngestResponse(
            trace_id=tr_id,
            span_id=sp_id,
            service=req.service,
            indexed_total_spans=total,
            status="INDEXED_DUCKDB",
        )

    def get_evidence_for_service(self, target_service: str) -> tuple[list[str], list[str]]:
        with self._lock:
            exact_spans = [
                s for s in reversed(self._spans) if s["status"] == "ERROR" and s["service"] == target_service
            ]
            err_spans = exact_spans or [
                s
                for s in reversed(self._spans)
                if s["status"] == "ERROR" and s["service"] == "api-gateway"
            ]
            exact_logs = [
                lg for lg in reversed(self._logs) if lg["level"] == "ERROR" and lg["service"] == target_service
            ]
            err_logs = exact_logs or [
                lg
                for lg in reversed(self._logs)
                if lg["level"] == "ERROR" and lg["service"] == "checkout-api"
            ]
        trace_ids = list(dict.fromkeys([s["trace_id"] for s in err_spans]))[:4]
        log_lines = [
            f"[{lg['service']}] HTTP {lg['status_code']} ({lg['latency_ms']}ms): {lg['message']}"
            for lg in err_logs[:4]
        ]
        return trace_ids, log_lines

    def export_incidents_csv(self, items: list[IncidentExportItem]) -> bytes:
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["id", "title", "severity", "status", "root_service", "mttr_seconds", "summary"])
        for it in items:
            writer.writerow(
                [
                    it.id,
                    sanitize_csv_cell(it.title),
                    sanitize_csv_cell(it.severity),
                    sanitize_csv_cell(it.status),
                    sanitize_csv_cell(it.root_service),
                    it.mttr_seconds if it.mttr_seconds is not None else "",
                    sanitize_csv_cell(it.summary),
                ]
            )
        return buf.getvalue().encode("utf-8")
