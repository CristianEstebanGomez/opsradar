from __future__ import annotations

import json
import time
from datetime import UTC, datetime

import httpx
import redis

from app.config import Settings
from app.models import AnalyzeIncidentRequest, AnalyzeIncidentResponse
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
    },
    "redis-cache": {
        "chain": ["api-gateway", "auth-service", "redis-cache"],
        "blast": ["auth-service (JWT lookup spike)", "checkout-api (cart cache miss)", "api-gateway (elevated p99)"],
        "mitigations": [
            "Disable synchronous RDB snapshot on primary (`CONFIG SET save ''`) to eliminate fork copy-on-write stalls",
            "Enable short 15s local in-memory JWT verification LRU cache on auth-service pods",
            "Failover read traffic to Redis replica while primary fragmentation drops below 1.2",
        ],
    },
    "payment-worker": {
        "chain": ["api-gateway", "checkout-api", "payment-worker"],
        "blast": ["payment-worker (acquirer 502 retry storm)", "checkout-api (thread exhaustion)"],
        "mitigations": [
            "Clamp exponential backoff retries on payment-worker (`max_retries=1` with jitter) to halt amplification",
            "Route card authorizations to secondary acquirer PSP via dynamic weighted gateway config",
            "Enable graceful queued checkout mode for pending payment intents",
        ],
    },
    "checkout-api": {
        "chain": ["api-gateway", "checkout-api"],
        "blast": ["checkout-api (CFS CPU throttling)", "api-gateway (upstream 504 timeouts)"],
        "mitigations": [
            "Roll back checkout-api deployment from v2.14.3 -> v2.14.2 (`kubectl rollout undo deploy/checkout-api`)",
            "Raise CPU container limit temporarily from 500m -> 1200m to clear request backlog",
            "Inspect flamegraph hot regex loop in `validate-cart` before re-promoting build",
        ],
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

        summary = (
            f"Root cause isolated on `{top_svc}` driving cascading latency/errors along "
            f"{' -> '.join(causal_chain)}. Statistical tail deviation reached "
            f"z={anomalies[0].z_score if anomalies else 6.4} on {anomalies[0].service if anomalies else top_svc}."
        )
        source = "deterministic_sre_correlator"
        confidence = 92

        # Determine whether caller supplied BYOK or server :free key applies safely
        key = (req.byok_api_key or "").strip() or self.settings.openrouter_api_key.strip()
        is_byok = bool((req.byok_api_key or "").strip())
        model = (req.byok_model or "").strip() if is_byok else self.settings.openrouter_model

        if key and (is_byok or (self._allow_server_model(model) and self._consume_demo_quota(client_ip))):
            llm_summary = await self._query_openrouter_rca(key, model, req, causal_chain, log_samples)
            if llm_summary:
                summary = llm_summary
                source = "openrouter_byok" if is_byok else "openrouter_free"
                confidence = 95

        postmortem = self._build_postmortem_md(req, top_svc, causal_chain, summary, mitigations, trace_ids)
        return AnalyzeIncidentResponse(
            incident_id=req.incident_id,
            root_cause_service=top_svc,
            causal_chain=causal_chain,
            blast_radius=blast_radius,
            confidence_pct=confidence,
            source=source,  # type: ignore[arg-type]
            summary=summary,
            anomalies=anomalies[:5],
            evidence_trace_ids=trace_ids,
            evidence_log_samples=log_samples,
            recommended_mitigations=mitigations,
            postmortem_markdown=postmortem,
            analyze_ms=round((time.perf_counter() - t0) * 1000.0, 2),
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
    ) -> str | None:
        prompt = (
            f"Incident: {req.title} ({req.severity}). Causal chain: {' -> '.join(chain)}. "
            f"Recent error logs: {json.dumps(logs[:3])}. "
            "Respond with a concise 2-sentence SRE root-cause explanation grounded only in these facts."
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
