# OpsRadar + AI Incident Commander — Functional & Technical Specification (`SPEC.md`)

## 1. Overview

**OpsRadar** is an SRE Observability, Fault Injection, Distributed Tracing, and AI Root-Cause Analysis platform built on **Angular 21**, **Java 21 (Spring Boot 3.5 + PostgreSQL + Redis + SSE + GraphQL `@BatchMapping`)**, and **Python 3.12 (FastAPI + Polars + NumPy + DuckDB + `sqlglot` AST Sandbox + OpenRouter `:free`/BYOK)**.

## 2. Core Capabilities

1. **Incident War-Room & Live Service Topology (`/war-room`)**
   - Monitors 6 interconnected production services: `api-gateway`, `auth-service`, `checkout-api`, `payment-worker`, `postgres-primary`, and `redis-cache`.
   - Real-time **HTML5 Canvas Topology Radar** receiving SSE ticks (`/api/v1/stream/radar`) displaying per-service RPS, `p99` latency, and error ratio.
   - **Chaos Fault Injector (`POST /api/v1/chaos/inject`)**: Injects realistic cascading failures (`db_pool_exhaustion`, `redis_latency_spike`, `payment_gateway_502`, `cpu_throttling`, or `recover_all`), immediately raising upstream `5xx`/latency, generating correlated OTel error spans + structured logs, and opening trackable incidents in PostgreSQL.

2. **AI Incident Commander & Span Waterfall (`/commander`)**
   - Selects any active or historical incident, filters correlated OpenTelemetry trace waterfalls automatically, and invokes `POST /api/v1/incidents/{id}/analyze` with optional natural-language triage questions.
   - Computes z-score statistical latency/error deltas across baseline vs incident windows, traverses parent-child OpenTelemetry trace graphs, extracts top failing span IDs and log signatures, and prompts **OpenRouter `:free` / user BYOK** (with deterministic local SRE correlation fallback when offline/no key).
   - Displays **Distributed Trace Span Waterfall** showing exact parent/child execution duration and error root span isolation, GraphQL `@BatchMapping` audit timelines, plus one-click lifecycle actions (`Mark Mitigated`, `Apply Auto-Fix & Resolve`) with PostgreSQL MTTR tracking and copyable Markdown Postmortem.

3. **Sandboxed DuckDB LogQL / OTel Span SQL Studio (`/logs`)**
   - Queries live in-memory `otel_spans` and `structured_logs` tables via **dual-layer sandboxed DuckDB** (plus dry-run AST security verifier at `POST /api/v1/logs/sql/verify`):
     - `sqlglot` AST allowlisting (single `SELECT` only, read-only approved views, blocks `read_text`/`httpfs`/`DROP`/multi-statements, clamps `LIMIT <= 200`).
     - Locked DuckDB engine (`enable_external_access = false`, `lock_configuration = true`, `256MB` RAM cap, `3s` interrupt timer).
   - CWE-1236 hardened CSV incident export (`/api/v1/export/incidents.csv`).

4. **SLO Error Budgets & OTLP Ingestor (`/slos`)**
   - Displays 30-day rolling Availability/Latency SLO definitions stored in PostgreSQL vs live error-budget burn rate.
   - Accepts synthetic/custom **OTLP Span JSON Ingestion** (`POST /api/v1/ingest/span`), immediately indexing new spans into DuckDB & updating topology health + `otlp_ingest_audit`.
