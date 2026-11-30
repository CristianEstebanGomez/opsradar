# OpsRadar Load Benchmark: Service Topology vs GraphQL `@BatchMapping` vs OTel Traces vs DuckDB Log SQL

Executed against the live Docker Compose stack (`frontend` Nginx -> `backend-java` Spring Boot 3.5 / Java 21 -> `postgres` 16 / `redis` 7 / `engine-python` FastAPI + Polars + DuckDB `sqlglot`) using [`tests/k6/opsradar-benchmark.js`](../../tests/k6/opsradar-benchmark.js).

## Scenario & Workload

- **Tool:** `grafana/k6:latest`
- **Load Profile:** `8` Virtual Users (`vus`), `15s` sustained run (`365` complete iterations, `1110` HTTP requests, `73.29 req/s`)
- **Measured Paths:**
  1. `GET /api/v1/topology` (6-service dependency mesh + 12m rolling tail latency)
  2. `POST /graphql` (`incidents` + `@BatchMapping` timelineEvents)
  3. `GET /api/v1/traces` (Recent OTel root spans + waterfall reconstruction)
  4. `POST /api/v1/logs/sql` (DuckDB `sqlglot` AST sandbox aggregation over `otel_spans`)

## Measured Results

| Endpoint / Operation | Avg | Median (p50) | p90 | p95 | Max | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **OTel Traces & Waterfall (`/api/v1/traces`)** | `8.44 ms` | `6.96 ms` | `14.24 ms` | `18.56 ms` | `28.27 ms` | `200 OK` |
| **REST Service Topology (`/api/v1/topology`)** | `9.34 ms` | `7.18 ms` | `13.73 ms` | `21.01 ms` | `94.76 ms` | `200 OK` |
| **GraphQL `incidents` + `@BatchMapping` (`/graphql`)** | `10.91 ms` | `8.75 ms` | `16.47 ms` | `25.87 ms` | `42.48 ms` | `200 OK` |
| **Sandboxed DuckDB Log SQL (`/api/v1/logs/sql`)** | `24.45 ms` | `21.54 ms` | `27.49 ms` | `36.59 ms` | `56.79 ms` | `200 OK` |
| **Overall HTTP Duration** | **`9.76 ms`** | **`7.60 ms`** | **`16.25 ms`** | **`22.54 ms`** | **`94.76 ms`** | **PASS (`< 250ms`)** |

- **Checks Succeeded:** `100.00%` (`1110 / 1110`)
- **Failed Requests:** `0.00%` (`0 / 1110`, threshold `< 2%`)
- **Network Throughput:** `5.3 MB` received (`347 kB/s`), `186 kB` sent (`12 kB/s`)
