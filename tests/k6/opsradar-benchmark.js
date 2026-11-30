import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://host.docker.internal:8080';

const topologyLatency = new Trend('rest_topology_ms');
const graphqlBatchLatency = new Trend('graphql_incidents_batch_ms');
const tracesLatency = new Trend('rest_otel_traces_ms');
const duckdbLogsLatency = new Trend('duckdb_log_sql_ms');

export const options = {
  vus: 8,
  duration: '15s',
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<250'],
  },
};

export default function () {
  const topoRes = http.get(`${BASE}/api/v1/topology`);
  topologyLatency.add(topoRes.timings.duration);
  check(topoRes, { 'REST /topology 200': (r) => r.status === 200 });

  const gqlPayload = JSON.stringify({
    query: `{
      incidents {
        id
        title
        status
        timelineEvents {
          actor
          eventType
        }
      }
    }`,
  });
  const gqlRes = http.post(`${BASE}/graphql`, gqlPayload, {
    headers: { 'Content-Type': 'application/json' },
  });
  graphqlBatchLatency.add(gqlRes.timings.duration);
  check(gqlRes, { 'GraphQL incidents 200': (r) => r.status === 200 });

  const trRes = http.get(`${BASE}/api/v1/traces`);
  tracesLatency.add(trRes.timings.duration);
  check(trRes, { 'REST /traces 200': (r) => r.status === 200 });

  // Respect compute limit (30/min) by executing DuckDB SQL on VU 1
  if (__VU === 1 && __ITER < 15) {
    const sqlPayload = JSON.stringify({
      sql: "SELECT service, COUNT(*) AS cnt, ROUND(AVG(duration_ms), 2) AS avg_ms FROM otel_spans GROUP BY service",
    });
    const sqlRes = http.post(`${BASE}/api/v1/logs/sql`, sqlPayload, {
      headers: { 'Content-Type': 'application/json' },
    });
    duckdbLogsLatency.add(sqlRes.timings.duration);
    check(sqlRes, { 'DuckDB /logs/sql 200': (r) => r.status === 200 });
  }

  sleep(0.3);
}
