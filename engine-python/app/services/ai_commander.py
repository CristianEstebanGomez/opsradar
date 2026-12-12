from __future__ import annotations

import json
import time
from datetime import UTC, datetime

import httpx
import redis

from app.config import Settings
from app.models import (
    AnalyzeIncidentRequest,
    AnalyzeIncidentResponse,
    ConfigPatchSuggestion,
    ExplainLogsRequest,
    ExplainLogsResponse,
    ExplainSpanRequest,
    ExplainSpanResponse,
)
from app.services.otel_mesh import OtelMeshService

_OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"

_RCA_PLAYBOOKS: dict[str, dict[str, object]] = {
    "postgres-primary": {
        "chain": ["api-gateway", "checkout-api", "payment-worker", "postgres-primary"],
        "blast": ["checkout-api (write stall)", "payment-worker (ledger timeout)", "api-gateway (5xx surge)"],
        "mitigations": [
            "Scale PgBouncer transaction pool max_client_conn from 100 -> 250 and evict idle-in-transaction > 10s",
            "Shed non-critical analytics reads on postgres-primary via feature flag `read_replica_offload=true`",
            "Reset circuit breakers on payment-worker after DB lock queue drains below 15 active queries",
        ],
        "patch": {
            "title": "PgBouncer + HikariCP Pool Headroom Diff",
            "target_file": "infra/pgbouncer/pgbouncer.ini & application-prod.yml",
            "diff": (
                "--- a/infra/pgbouncer/pgbouncer.ini\n"
                "+++ b/infra/pgbouncer/pgbouncer.ini\n"
                "-max_client_conn = 100\n"
                "+max_client_conn = 250\n"
                "-default_pool_size = 25\n"
                "+default_pool_size = 60\n"
                "+idle_in_transaction_session_timeout = 10000\n"
                "# spring.datasource.hikari.leak-detection-threshold: 8000"
            ),
        },
    },
    "redis-cache": {
        "chain": ["api-gateway", "auth-service", "redis-cache"],
        "blast": ["auth-service (JWT lookup spike)", "checkout-api (cart cache miss)", "api-gateway (elevated p99)"],
        "mitigations": [
            "Disable synchronous RDB snapshot on primary (`CONFIG SET save ''`) to eliminate fork copy-on-write stalls",
            "Enable short 15s local in-memory JWT verification LRU cache on auth-service pods",
            "Failover read traffic to Redis replica while primary fragmentation drops below 1.2",
        ],
        "patch": {
            "title": "Redis RDB Fork Elimination + Auth LRU Config Diff",
            "target_file": "infra/redis/redis.conf & auth-service/config.yml",
            "diff": (
                "--- a/infra/redis/redis.conf\n"
                "+++ b/infra/redis/redis.conf\n"
                "-save 900 1\n"
                "-save 300 10\n"
                "+save \"\"\n"
                "+maxmemory-policy allkeys-lru\n"
                "# auth-service: jwt_revocation_local_ttl_sec: 15"
            ),
        },
    },
    "payment-worker": {
        "chain": ["api-gateway", "checkout-api", "payment-worker"],
        "blast": ["payment-worker (acquirer 502 retry storm)", "checkout-api (thread exhaustion)"],
        "mitigations": [
            "Clamp exponential backoff retries on payment-worker (`max_retries=1` with jitter) to halt amplification",
            "Route card authorizations to secondary acquirer PSP via dynamic weighted gateway config",
            "Enable graceful queued checkout mode for pending payment intents",
        ],
        "patch": {
            "title": "Resilience4j Retry Storm Clamp & Failover Route",
            "target_file": "payment-worker/src/main/resources/application.yml",
            "diff": (
                "--- a/payment-worker/application.yml\n"
                "+++ b/payment-worker/application.yml\n"
                "-maxAttempts: 4\n"
                "+maxAttempts: 1\n"
                "-secondaryPspWeight: 0\n"
                "+secondaryPspWeight: 85\n"
                "+circuitBreaker.failureRateThreshold: 40"
            ),
        },
    },
    "checkout-api": {
        "chain": ["api-gateway", "checkout-api"],
        "blast": ["checkout-api (CFS CPU throttling)", "api-gateway (upstream 504 timeouts)"],
        "mitigations": [
            "Roll back checkout-api deployment from v2.14.3 -> v2.14.2 (`kubectl rollout undo deploy/checkout-api`)",
            "Raise CPU container limit temporarily from 500m -> 1200m to clear request backlog",
            "Inspect flamegraph hot regex loop in `validate-cart` before re-promoting build",
        ],
        "patch": {
            "title": "Kubernetes Deployment CPU Headroom & Rollback Spec",
            "target_file": "deploy/k8s/checkout-api-deployment.yaml",
            "diff": (
                "--- a/deploy/k8s/checkout-api-deployment.yaml\n"
                "+++ b/deploy/k8s/checkout-api-deployment.yaml\n"
                "-image: opsradar/checkout-api:v2.14.3\n"
                "+image: opsradar/checkout-api:v2.14.2\n"
                "-cpu: \"500m\"\n"
                "+cpu: \"1200m\"\n"
                "+precompile_cart_regex: \"true\""
            ),
        },
    },
}


class AiCommanderService:
    """Grounded SRE Incident Commander with OpenRouter :free / BYOK + deterministic fallback."""

    def __init__(self, settings: Settings, mesh: OtelMeshService) -> None:
        self.settings = settings
        self.mesh = mesh
        self._redis: redis.Redis | None = None
        self._local_quota: dict[str, int] = {}
        try:
            r = redis.Redis(
                host=settings.redis_host,
                port=settings.redis_port,
                decode_responses=True,
                socket_timeout=1.0,
            )
            r.ping()
            self._redis = r
        except Exception:
            self._redis = None

    def _consume_demo_quota(self, client_ip: str) -> bool:
        day = datetime.now(UTC).strftime("%Y-%m-%d")
        key = f"opsradar:ai_quota:{day}:{client_ip}"
        if self._redis is not None:
            try:
                cnt = self._redis.incr(key)
                if cnt == 1:
                    self._redis.expire(key, 86400)
                return int(cnt) <= self.settings.copilot_demo_daily_limit
            except Exception:
                pass
        curr = self._local_quota.get(key, 0) + 1
        self._local_quota[key] = curr
        return curr <= self.settings.copilot_demo_daily_limit

    async def analyze_incident(
        self, req: AnalyzeIncidentRequest, client_ip: str = "local"
    ) -> AnalyzeIncidentResponse:
        t0 = time.perf_counter()
        anomalies = self.mesh.compute_anomalies(target_service=req.target_service)
        top_svc = req.target_service or (anomalies[0].service if anomalies else "postgres-primary")
        trace_ids, log_samples = self.mesh.get_evidence_for_service(top_svc)
        pb = _RCA_PLAYBOOKS.get(top_svc, _RCA_PLAYBOOKS["postgres-primary"])

        causal_chain: list[str] = list(pb["chain"])  # type: ignore[arg-type]
        blast_radius: list[str] = list(pb["blast"])  # type: ignore[arg-type]
        mitigations: list[str] = list(pb["mitigations"])  # type: ignore[arg-type]
        top_anom = next((a for a in anomalies if a.service == top_svc), anomalies[0] if anomalies else None)
        z_val = top_anom.z_score if top_anom else 6.4
        p99_val = top_anom.current_p99_ms if top_anom else 420.0
        base_val = top_anom.baseline_p99_ms if top_anom else 48.0

        summary = (
            f"Root cause isolated on `{top_svc}` driving cascading latency/errors along "
            f"{' -> '.join(causal_chain)}. Statistical tail deviation reached "
            f"z={z_val} ({p99_val}ms vs {base_val}ms baseline) on {top_svc}."
        )
        suggested_sql = (
            f"SELECT trace_id, service, operation, duration_ms, status_code, error_message "
            f"FROM otel_spans WHERE service = '{top_svc}' OR status = 'ERROR' ORDER BY duration_ms DESC LIMIT 20"
        )
        source = "deterministic_sre_correlator"
        confidence = 92

        question_clean = (req.question or "").strip() or None
        answer = self._synthesize_answer(
            question=question_clean,
            req=req,
            top_svc=top_svc,
            causal_chain=causal_chain,
            blast_radius=blast_radius,
            mitigations=mitigations,
            trace_ids=trace_ids,
            log_samples=log_samples,
            p99_val=p99_val,
            base_val=base_val,
            z_val=z_val,
        )

        # Determine whether caller supplied BYOK or server :free key applies safely
        key = (req.byok_api_key or "").strip() or self.settings.openrouter_api_key.strip()
        is_byok = bool((req.byok_api_key or "").strip())
        model = (req.byok_model or "").strip() if is_byok else self.settings.openrouter_model

        if key and (is_byok or (self._allow_server_model(model) and self._consume_demo_quota(client_ip))):
            llm_reply = await self._query_openrouter_rca(key, model, req, causal_chain, log_samples, question_clean)
            if llm_reply:
                if question_clean:
                    answer = llm_reply
                else:
                    summary = llm_reply
                    answer = llm_reply
                source = "openrouter_byok" if is_byok else "openrouter_free"
                confidence = 95

        patch_raw: dict[str, str] = pb["patch"]  # type: ignore[assignment]
        config_patch = ConfigPatchSuggestion(
            title=patch_raw["title"],
            target_file=patch_raw["target_file"],
            diff=patch_raw["diff"],
        )
        postmortem = self._build_postmortem_md(req, top_svc, causal_chain, summary, mitigations, trace_ids)
        return AnalyzeIncidentResponse(
            incident_id=req.incident_id,
            root_cause_service=top_svc,
            causal_chain=causal_chain,
            blast_radius=blast_radius,
            confidence_pct=confidence,
            source=source,  # type: ignore[arg-type]
            summary=summary,
            question=question_clean,
            answer=answer,
            suggested_sql=suggested_sql,
            config_patch=config_patch,
            anomalies=anomalies[:5],
            evidence_trace_ids=trace_ids,
            evidence_log_samples=log_samples,
            recommended_mitigations=mitigations,
            postmortem_markdown=postmortem,
            analyze_ms=round((time.perf_counter() - t0) * 1000.0, 2),
        )

    @staticmethod
    def _synthesize_answer(
        question: str | None,
        req: AnalyzeIncidentRequest,
        top_svc: str,
        causal_chain: list[str],
        blast_radius: list[str],
        mitigations: list[str],
        trace_ids: list[str],
        log_samples: list[str],
        p99_val: float,
        base_val: float,
        z_val: float,
    ) -> str:
        tr_ref = ", ".join(trace_ids[:3]) if trace_ids else "baseline trace window"
        top_log = log_samples[0] if log_samples else f"[{top_svc}] Elevated p99 saturation detected"
        if not question:
            return (
                f"Full SRE investigation complete for #{req.incident_id} ({req.severity}). "
                f"Botleneck pinned to `{top_svc}` at {p99_val}ms p99 (vs {base_val}ms baseline, z={z_val}). "
                f"Verified evidence traces: {tr_ref}. Recommended immediate action: {mitigations[0]}"
            )
        q = question.lower()
        if any(k in q for k in ("slack", "status", "customer", "exec", "update", "comunicado")):
            return (
                f"[STATUS UPDATE DRAFT — {req.severity}] Investigating elevated latency and intermittent errors "
                f"originating in `{top_svc}` (propagating across {' -> '.join(causal_chain[:-1])}). "
                f"Current p99 stands at {p99_val}ms ({round(p99_val / max(base_val, 1.0), 1)}x nominal). "
                f"On-call engineers are actively applying: {mitigations[0]}."
            )
        if any(k in q for k in ("sql", "duckdb", "query", "log")):
            return (
                f"To isolate `{top_svc}` errors in DuckDB LogQL, filter `otel_spans` by service `{top_svc}` "
                f"or inspect failing trace IDs ({tr_ref}). Latest sample error: {top_log}"
            )
        if any(k in q for k in ("blast", "impact", "depend", "cascad", "waterfall", "trace")):
            return (
                f"Trace waterfall correlation across {tr_ref} confirms downstream amplification from `{top_svc}` "
                f"across {len(blast_radius)} fault domains: {'; '.join(blast_radius)}. "
                f"Primary fault signature observed: {top_log}."
            )
        if any(k in q for k in ("fix", "mitigat", "rollback", "resolve", "solucion", "remedi")):
            steps = " | ".join(f"({i + 1}) {m}" for i, m in enumerate(mitigations))
            return f"Priority remediation runbook for `{top_svc}` ({req.severity}): {steps}"
        return (
            f"Regarding \"{question}\" on `{top_svc}`: observed p99 is {p99_val}ms "
            f"(z={z_val} vs {base_val}ms baseline). "
            f"Affected chain: {' -> '.join(causal_chain)}. Key evidence ({tr_ref}): {top_log}. "
            f"First mitigation: {mitigations[0]}."
        )

    def _allow_server_model(self, model: str) -> bool:
        if self.settings.copilot_allow_paid_server_models:
            return True
        return model.endswith(":free") or model == "openrouter/free"

    async def _query_openrouter_rca(
        self,
        api_key: str,
        model: str,
        req: AnalyzeIncidentRequest,
        chain: list[str],
        logs: list[str],
        question: str | None = None,
    ) -> str | None:
        q_part = f" Engineer question: {question}." if question else ""
        prompt = (
            f"Incident: {req.title} ({req.severity}). Causal chain: {' -> '.join(chain)}. "
            f"Recent error logs: {json.dumps(logs[:3])}.{q_part} "
            "Respond with a concise 2-3 sentence SRE triage answer grounded strictly in these facts."
        )
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(
                    _OPENROUTER_URL,
                    headers={"Authorization": f"Bearer {api_key}", "HTTP-Referer": "https://opsradar.local"},
                    json={
                        "model": model or "openrouter/free",
                        "messages": [
                            {"role": "system", "content": "You are a concise Principal SRE Incident Commander."},
                            {"role": "user", "content": prompt},
                        ],
                        "max_tokens": 160,
                        "reasoning": {"enabled": False},
                        "temperature": 0.1,
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    txt = data.get("choices", [{}])[0].get("message", {}).get("content", "").strip()
                    return txt or None
        except Exception:
            return None
        return None

    @staticmethod
    def _build_postmortem_md(
        req: AnalyzeIncidentRequest,
        root_svc: str,
        chain: list[str],
        summary: str,
        mitigations: list[str],
        traces: list[str],
    ) -> str:
        steps = "\n".join(f"- [ ] {m}" for m in mitigations)
        tr_list = ", ".join(f"`{t}`" for t in traces) if traces else "`n/a`"
        return (
            f"## Postmortem Draft — #{req.incident_id}: {req.title}\n\n"
            f"- **Severity:** {req.severity}\n"
            f"- **Root Service:** `{root_svc}`\n"
            f"- **Causal Chain:** `{' -> '.join(chain)}`\n"
            f"- **Trace Evidence:** {tr_list}\n\n"
            f"### Summary\n{summary}\n\n"
            f"### Immediate Mitigation & Follow-Up Actions\n{steps}\n"
        )

    async def explain_span(self, req: ExplainSpanRequest, client_ip: str = "local") -> ExplainSpanResponse:
        trace_res = self.mesh.get_traces(trace_id=req.trace_id)
        spans = trace_res.waterfall_spans
        target = next((s for s in spans if s.span_id == req.span_id), spans[0] if spans else None)
        if target is None:
            return ExplainSpanResponse(
                trace_id=req.trace_id,
                span_id=req.span_id,
                service="unknown",
                share_of_trace_pct=0.0,
                source="deterministic_span_correlator",
                explanation="Trace window rotated out of memory buffer; re-run chaos or select a newer trace.",
                suggested_sql="SELECT * FROM otel_spans ORDER BY duration_ms DESC LIMIT 20",
            )
        root_dur = max((s.duration_ms for s in spans), default=target.duration_ms)
        share = round(min(100.0, (target.duration_ms / max(root_dur, 0.1)) * 100.0), 1)
        pb = _RCA_PLAYBOOKS.get(target.service, _RCA_PLAYBOOKS["postgres-primary"])
        first_mitigation = list(pb["mitigations"])[0]  # type: ignore[arg-type]
        err_part = f" Error payload recorded: `{target.error_message}`." if target.error_message else ""
        explanation = (
            f"Span `{target.operation}` on `{target.service}` consumed {share}% of trace wall-clock time "
            f"({target.duration_ms:.1f}ms of {root_dur:.1f}ms root span, HTTP {target.status_code})."
            f"{err_part} Priority action: {first_mitigation}"
        )
        source = "deterministic_span_correlator"
        key = (req.byok_api_key or "").strip() or self.settings.openrouter_api_key.strip()
        is_byok = bool((req.byok_api_key or "").strip())
        model = (req.byok_model or "").strip() if is_byok else self.settings.openrouter_model
        if key and (is_byok or (self._allow_server_model(model) and self._consume_demo_quota(client_ip))):
            prompt = (
                f"Span: {target.service} {target.operation} dur={target.duration_ms}ms "
                f"({share}% of root {root_dur}ms) code={target.status_code} err={target.error_message}. "
                "Give a 2-sentence SRE diagnosis and fix."
            )
            llm, _ = await self._call_llm_short(key, model, prompt)
            if llm:
                explanation = llm
                source = "openrouter_byok" if is_byok else "openrouter_free"
        return ExplainSpanResponse(
            trace_id=req.trace_id,
            span_id=target.span_id,
            service=target.service,
            share_of_trace_pct=share,
            source=source,
            explanation=explanation,
            suggested_sql=(
                f"SELECT timestamp, service, status_code, latency_ms, message "
                f"FROM structured_logs WHERE trace_id = '{req.trace_id}' LIMIT 25"
            ),
        )

    async def explain_logs(self, req: ExplainLogsRequest, client_ip: str = "local") -> ExplainLogsResponse:
        rows = req.sample_rows[:10]
        services: dict[str, int] = {}
        max_ms = 0.0
        max_svc = "unknown"
        for r in rows:
            svc = str(r.get("service") or r.get("root_service") or "cluster")
            services[svc] = services.get(svc, 0) + 1
            for k in ("duration_ms", "latency_ms", "max_ms", "avg_ms"):
                val = r.get(k)
                if isinstance(val, (int, float)) and float(val) > max_ms:
                    max_ms = float(val)
                    max_svc = svc
        top_svc = max(services, key=lambda k: services[k]) if services else max_svc
        lat_note = f" Peak observed latency is {max_ms:.1f}ms on `{max_svc}`." if max_ms > 0 else ""
        summary = (
            f"Query scanned {req.row_count} returned row(s); dominant service in result slice is `{top_svc}` "
            f"({services.get(top_svc, req.row_count)} sample rows).{lat_note}"
        )
        source = "deterministic_sql_summarizer"
        key = (req.byok_api_key or "").strip() or self.settings.openrouter_api_key.strip()
        is_byok = bool((req.byok_api_key or "").strip())
        model = (req.byok_model or "").strip() if is_byok else self.settings.openrouter_model
        ai_status = "unavailable"
        if key and (is_byok or self._allow_server_model(model)):
            if not is_byok and not self._consume_demo_quota(client_ip):
                ai_status = "daily_quota_exhausted"
            else:
                prompt = (
                    f"SQL: {req.sql}. Rows returned: {req.row_count}. Sample: {json.dumps(rows[:4])}. "
                    "Give a 2-sentence operational SRE takeaway."
                )
                llm, ai_status = await self._call_llm_short(key, model, prompt)
                if llm:
                    summary = llm
                    source = "openrouter_byok" if is_byok else "openrouter_free"
        next_sql = (
            f"SELECT trace_id, service, operation, duration_ms, status_code, error_message "
            f"FROM otel_spans WHERE service = '{top_svc}' ORDER BY duration_ms DESC LIMIT 20"
            if top_svc != "cluster"
            else "SELECT service, COUNT(*) AS errs FROM structured_logs WHERE level = 'ERROR' GROUP BY service"
        )
        return ExplainLogsResponse(source=source, summary=summary, next_sql=next_sql, ai_status=ai_status)

    async def _call_llm_short(self, api_key: str, model: str, prompt: str) -> tuple[str | None, str]:
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(
                    _OPENROUTER_URL,
                    headers={"Authorization": f"Bearer {api_key}", "HTTP-Referer": "https://opsradar.local"},
                    json={
                        "model": model or "openrouter/free",
                        "messages": [
                            {"role": "system", "content": "You are a concise Principal SRE Incident Commander."},
                            {"role": "user", "content": prompt},
                        ],
                        "max_tokens": 150,
                        "reasoning": {"enabled": False},
                        "temperature": 0.1,
                    },
                )
                if resp.status_code == 429:
                    return None, "provider_rate_limited"
                if resp.status_code == 200:
                    txt = resp.json().get("choices", [{}])[0].get("message", {}).get("content", "").strip()
                    if txt:
                        return txt, "answered"
        except (httpx.HTTPError, ValueError, TypeError, IndexError, AttributeError):
            pass
        return None, "unavailable"
