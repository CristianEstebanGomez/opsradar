# OpsRadar · Service health and incident investigation

**[Open OpsRadar ↗](https://opsradar.34-175-61-238.sslip.io/)** · [Mobile view](docs/screenshots/phone.jpg) · [Architecture](#architecture) · [Run locally](#quickstart) · [Deployment](docs/release.md)

[![CI on main](https://github.com/CristianEstebanGomez/opsradar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/CristianEstebanGomez/opsradar/actions/workflows/ci.yml) [![MIT license](https://img.shields.io/badge/license-MIT-245650)](LICENSE)

Monitor three deployed APIs, inspect response times and investigate simulated incidents in a separate SRE lab using Spring Boot, Angular and Python.

[![API status with recent latency and seven-day and thirty-day check success](docs/screenshots/overview.jpg)](https://opsradar.34-175-61-238.sslip.io/)

## Which API is struggling, and how can you verify it from your own network?

Open **Diagnose** under any service. Inspect the read-only HTTP check, run it locally if you like and compare your latency with the monitor. The [incident lab](https://opsradar.34-175-61-238.sslip.io/war-room) uses a separate simulated checkout system.

**Data boundary.** The public monitor reads real endpoints. Fault injection, traces, logs and AI in the isolated lab require reviewer access. The browser cannot submit targets or execute commands.

The public walkthrough needs no account. [Reviewer sign-in](https://opsradar.34-175-61-238.sslip.io/_preview/login) unlocks restricted features. External AI responses depend on provider availability and quota.

OpsRadar checks three deployed portfolio APIs, shows the HTTP result and timing, and records outages and recoveries. It opens an incident after two failed checks and records recovery after a successful check. Two consecutive successful responses taking at least two seconds mark a service as degraded.

The response chart plots the latest 30 probes within the last half hour. Each service uses its own vertical scale. The 7 and 30 day figures divide successful HTTP checks by all recorded attempts over UTC calendar days. Gaps contribute no samples. There is no backfill before monitoring began.

Deployment operators configure probe targets using `OPSRADAR_MONITOR_TARGETS` as comma-separated `id|name|url` entries. The browser has read-only access to the results and cannot submit targets or execute commands.

GitHub Actions checks OpsRadar from outside the VM every 15 minutes. Two unsuccessful attempts to read fresh probe data open a GitHub issue assigned to the repository owner. A successful check closes it. GitHub may delay scheduled runs or pause them after 60 days of repository inactivity.

## How it works

**Angular** renders the service graph and trace waterfall. **Spring Boot** exposes REST, GraphQL and an event stream, with **PostgreSQL** storing incidents and service objectives. **FastAPI, Polars and DuckDB** aggregate and query telemetry. OpenRouter can explain trace and SQL results.

[Run locally](#quickstart) · [Production deployment](docs/release.md)

---

## Architecture

```mermaid
flowchart LR
    UI["Angular 21 War-Room UI\nObsidian Topology Canvas · Trace Waterfall · DuckDB LogQL"]
    GW["Spring Boot 4.1 Gateway (Java 21)\nREST · GraphQL @BatchMapping · SSE Stream · JWT · RateLimit"]
    PY["FastAPI Engine (Python 3.12)\nOTel Mesh · Chaos Injector · DuckDB sqlglot Sandbox · AI RCA"]
    PG[("PostgreSQL 16\nSLOs · Incidents & MTTR · Timeline · OTLP Audit")]
    RD[("Redis 7\nRate Limiting · AI Daily Quotas · Metric Cache")]

    UI <-->|"REST / GraphQL / SSE"| GW
    GW <-->|"HTTP/1.1 + Resilience4j"| PY
    GW <-->|"JDBC + Flyway"| PG
    GW <--> RD
    PY <--> RD
```

See [Functional Spec](docs/SPEC.md), [Architecture & ADRs](docs/architecture.md), [Design System](DESIGN.md), [Security Policy](SECURITY.md), and [Alternative hosting guide](docs/deploy-free.md).

---

## Key Capabilities

- **Live Incident War-Room & Dependency Radar (`/war-room`)**: Interactive HTML5 Canvas 6-service mesh showing real-time edge error pulses, `p99` latency, and RPS over SSE (`/api/v1/stream/radar`) + interactive **Chaos Fault Injector**.
- **AI Incident Commander & Distributed Trace Waterfall (`/commander`)**: Grounded z-score anomaly detection, custom Q&A triage, infrastructure **Config Diff Patch generator** (`PgBouncer / Redis / Resilience4j / Kubernetes`), click-any-span **AI Bottleneck Explainer**, and OpenTelemetry trace root-span correlation powered by OpenRouter `:free`/BYOK (plus deterministic local SRE fallback), lifecycle workflow (`OPEN -> MITIGATED -> RESOLVED`) with PostgreSQL MTTR tracking, and copyable Markdown Postmortem.
- **Zero-Trust DuckDB Log & Span SQL Studio (`/logs`)**: `sqlglot` AST allowlisting + locked DuckDB (`enable_external_access = false`, `lock_configuration = true`, `256MB` cap, `3s` timeout) querying `otel_spans` & `structured_logs`, one-click **AI Result Summarizer & Drill-Down SQL**, zero-error AST injection verifier (`/logs/sql/verify`), and CWE-1236 hardened CSV exports.
- **SLO Error Budgets & OTLP Span Ingestion (`/slos`)**: Live 30-day rolling error budget burn rates from PostgreSQL `slo_definitions` and interactive custom OTLP span JSON ingestion.
- **Verified Load Benchmark**: [`docs/benchmarks/opsradar-benchmark.md`](docs/benchmarks/opsradar-benchmark.md) (`100.00%` pass, `p(95) = 36.80 ms`).

---

## Feature gallery

- Incident War-Room & Dependency Radar: [`docs/screenshots/warroom.png`](docs/screenshots/warroom.png)
- AI Incident Commander & Trace Waterfall: [`docs/screenshots/commander.png`](docs/screenshots/commander.png)
- Zero-Trust DuckDB Log SQL Studio: [`docs/screenshots/logs.png`](docs/screenshots/logs.png)
- Mobile Responsive (`390px`): [`docs/screenshots/mobile.png`](docs/screenshots/mobile.png)

---

## Quickstart

```bash
cp .env.example .env
docker compose up --build -d
```

- **OpsRadar Studio:** `http://localhost:4200`
- **Spring Boot Swagger UI:** `http://localhost:8080/swagger-ui.html`
- **GraphiQL Explorer:** `http://localhost:8080/graphiql`
- **FastAPI Docs:** `http://localhost:8001/docs`

Production overlay with Caddy HTTPS:
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
```
