# OpsRadar — Architecture & Key Engineering Decisions

```mermaid
flowchart LR
    UI["Angular 21 War-Room UI\nObsidian Canvas Topology · Trace Waterfall · DuckDB Log Studio"]
    GW["Spring Boot 3.5 Gateway (Java 21)\nREST · GraphQL @BatchMapping · SSE Radar · Demo JWT · RateLimit"]
    PY["FastAPI Engine (Python 3.12)\nOTel Mesh · Chaos Injector · DuckDB sqlglot · AI RCA (OpenRouter/Fallback)"]
    PG[("PostgreSQL 16\nSLOs · Incidents & MTTR · Timeline · OTLP Audit")]
    RD[("Redis 7\nRate Limiting · AI Daily Quotas · Metric Cache")]

    UI <-->|"REST / GraphQL / SSE"| GW
    GW <-->|"HTTP/1.1 + Resilience4j"| PY
    GW <-->|"JDBC + Flyway"| PG
    GW <--> RD
    PY <--> RD
```

## Architecture Decision Records (ADRs)

1. **ADR-01 — Deterministic Cascading Fault Physics + AI Grounding:** Rather than faking random alert strings, fault injection modifies dependency latency/error matrices on downstream nodes (`postgres-primary`, `redis-cache`, `payment-worker`) and propagates queue amplification up to `checkout-api` and `api-gateway`. The AI Incident Commander inspects those exact OTel trace trees and statistical z-scores before drafting mitigations.
2. **ADR-02 — Dual-Layer SQL Log Studio (`sqlglot` + Locked DuckDB):** SRE teams need flexible SQL slicing over millions of OTel spans/logs without exposing server files or memory exhaustion (`enable_external_access = false`, `lock_configuration = true`, `_DUCKDB_LOCK` serialization on Arrow-backed snapshots).
3. **ADR-03 — HTTP/1.1 Pinned Internal Gateway + GraphQL `@BatchMapping`:** Spring Boot `RestClient` pins `HttpClient.Version.HTTP_1_1` against Python Uvicorn (`h11`), preventing HTTP/2 `h2c` upgrade body drops on POST payloads, while `@BatchMapping` resolves `Incident.timelineEvents` in one SQL batch.
4. **ADR-04 — Zero-Cost Production & AI Quotas:** Ships with `:free`/BYOK OpenRouter support + Redis daily quota caps (`COPILOT_DEMO_DAILY_LIMIT=20`), deterministic local SRE RCA fallback, and a `<= 2.2 GB` Caddy HTTPS Docker overlay for Oracle Cloud Always Free ARM64.
