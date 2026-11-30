# OpsRadar Load Benchmark: Service Topology vs GraphQL `@BatchMapping` vs OTel Traces vs DuckDB Log SQL

Executed against the live Docker Compose stack (`frontend` Nginx -> `backend-java` Spring Boot 3.5 / Java 21 -> `postgres` 16 / `redis` 7 / `engine-python` FastAPI + Polars + DuckDB `sqlglot`) using [`tests/k6/opsradar-benchmark.js`](../../tests/k6/opsradar-benchmark.js).

## Scenario & Workload

- **Tool:** `grafana/k6:latest`
- **Load Profile:** `8` Virtual Users (`vus`), `15s` sustained run (`337` complete iterations, `1026` HTTP requests, `66.95 req/s`)
- **Measured Paths:**
  1. `GET /api/v1/topology` (6-service dependency mesh + 12m rolling tail latency)
  2. `POST /graphql` (`incidents` + `@BatchMapping` timelineEvents)
  3. `GET /api/v1/traces` (Recent OTel root spans + waterfall reconstruction)
  4. `POST /api/v1/logs/sql` (DuckDB `sqlglot` AST sandbox aggregation over `otel_spans`)

## Measured Results

| Endpoint / Operation | Avg | Median (p50) | p90 | p95 | Max | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **OTel Traces & Waterfall (`/api/v1/traces`)** | `13.29 ms` | `10.07 ms` | `22.65 ms` | `32.63 ms` | `54.58 ms` | `200 OK` |
| **REST Service Topology (`/api/v1/topology`)** | `19.62 ms` | `10.38 ms` | `25.27 ms` | `36.09 ms` | `301.80 ms` | `200 OK` |
| **GraphQL `incidents` + `@BatchMapping` (`/graphql`)** | `24.51 ms` | `13.71 ms` | `28.28 ms` | `42.17 ms` | `380.38 ms` | `200 OK` |
| **Sandboxed DuckDB Log SQL (`/api/v1/logs/sql`)** | `48.70 ms` | `29.99 ms` | `54.77 ms` | `129.39 ms` | `286.30 ms` | `200 OK` |
| **Overall HTTP Duration** | **`19.56 ms`** | **`11.57 ms`** | **`26.54 ms`** | **`36.80 ms`** | **`380.38 ms`** | **PASS (`< 250ms`)** |

- **Checks Succeeded:** `100.00%` (`1026 / 1026`)
- **Failed Requests:** `0.00%` (`0 / 1026`, threshold `< 2%`)
- **Network Throughput:** `5.1 MB` received (`331 kB/s`), `172 kB` sent (`11 kB/s`)
