# OpsRadar Load Benchmark: Service Topology vs GraphQL `@BatchMapping` vs OTel Traces vs DuckDB Log SQL

Executed against the live Docker Compose stack (`frontend` Nginx -> `backend-java` Spring Boot 3.5 / Java 21 -> `postgres` 16 / `redis` 7 / `engine-python` FastAPI + Polars + DuckDB `sqlglot`) using [`tests/k6/opsradar-benchmark.js`](../../tests/k6/opsradar-benchmark.js).

## Scenario & Workload

- **Tool:** `grafana/k6:latest`
- **Load Profile:** `8` Virtual Users (`vus`), `15s` sustained run (`367` complete iterations, `1116` HTTP requests, `73.08 req/s`)
- **Measured Paths:**
  1. `GET /api/v1/topology` (6-service dependency mesh + 12m rolling tail latency)
  2. `POST /graphql` (`incidents` + `@BatchMapping` timelineEvents)
  3. `GET /api/v1/traces` (Recent OTel root spans + waterfall reconstruction)
  4. `POST /api/v1/logs/sql` (DuckDB `sqlglot` AST sandbox aggregation over `otel_spans`)

## Measured Results

| Endpoint / Operation | Avg | Median (p50) | p90 | p95 | Max | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **OTel Traces & Waterfall (`/api/v1/traces`)** | `8.53 ms` | `7.31 ms` | `14.38 ms` | `16.70 ms` | `30.43 ms` | `200 OK` |
| **REST Service Topology (`/api/v1/topology`)** | `9.54 ms` | `7.78 ms` | `13.99 ms` | `18.57 ms` | `53.12 ms` | `200 OK` |
| **GraphQL `incidents` + `@BatchMapping` (`/graphql`)** | `11.55 ms` | `9.19 ms` | `17.76 ms` | `23.15 ms` | `124.93 ms` | `200 OK` |
| **Sandboxed DuckDB Log SQL (`/api/v1/logs/sql`)** | `21.23 ms` | `20.65 ms` | `24.04 ms` | `25.53 ms` | `28.69 ms` | `200 OK` |
| **Overall HTTP Duration** | **`10.02 ms`** | **`8.09 ms`** | **`16.31 ms`** | **`20.31 ms`** | **`124.93 ms`** | **PASS (`< 250ms`)** |

- **Checks Succeeded:** `100.00%` (`1116 / 1116`)
- **Failed Requests:** `0.00%` (`0 / 1116`, threshold `< 2%`)
- **Network Throughput:** `5.1 MB` received (`335 kB/s`), `187 kB` sent (`12 kB/s`)
