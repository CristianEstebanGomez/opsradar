import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app, get_commander
from app.services.otel_mesh import sanitize_csv_cell

client = TestClient(app)


def test_topology_and_chaos_cascade_lifecycle() -> None:
    assert client.get("/health").status_code == 200
    base = client.get("/topology").json()
    assert len(base["nodes"]) == 6
    assert base["overall_status"] == "HEALTHY"

    inj = client.post("/chaos/inject", json={"scenario": "db_pool_exhaustion"})
    assert inj.status_code == 200
    assert "checkout-api" in inj.json()["affected_services"]

    degraded = client.get("/topology").json()
    assert degraded["overall_status"] == "CRITICAL"

    rec = client.post("/chaos/inject", json={"scenario": "recover_all"})
    assert rec.status_code == 200
    assert client.get("/topology").json()["overall_status"] == "HEALTHY"


def test_sql_sandbox_blocks_injections_and_allows_select() -> None:
    ok = client.post(
        "/logs/sql",
        json={"sql": "SELECT service, status, duration_ms FROM otel_spans WHERE status = 'ERROR' LIMIT 10"},
    )
    assert ok.status_code == 200
    assert ok.json()["row_count"] >= 1

    for bad_sql in [
        "DROP TABLE otel_spans",
        "SELECT * FROM read_text('/etc/passwd')",
        "SELECT * FROM otel_spans; DELETE FROM otel_spans",
    ]:
        bad = client.post("/logs/sql", json={"sql": bad_sql})
        assert bad.status_code == 400
        chk = client.post("/logs/sql/verify", json={"sql": bad_sql})
        assert chk.status_code == 200
        assert chk.json()["allowed"] is False


def test_ai_commander_rca_otlp_ingest_and_csv_sanitization() -> None:
    redis_traces = client.get("/traces?service=redis-cache")
    assert redis_traces.status_code == 200
    assert any(sp["service"] == "redis-cache" for sp in redis_traces.json()["waterfall_spans"])
    first_span = redis_traces.json()["waterfall_spans"][0]

    otlp = client.post(
        "/ingest/span",
        json={
            "service": "payment-worker",
            "operation": "POST /acquirer/authorize",
            "duration_ms": 1420.5,
            "status_code": 502,
            "error_message": "Upstream timeout test",
        },
    )
    assert otlp.status_code == 200
    assert otlp.json()["status"] == "INDEXED_DUCKDB"

    rca = client.post(
        "/incidents/analyze",
        json={
            "incident_id": 1,
            "title": "DB Pool Cascade",
            "target_service": "postgres-primary",
            "severity": "SEV-1",
            "description": "Pool saturation test",
            "question": "Draft customer status update",
        },
    )
    assert rca.status_code == 200
    body = rca.json()
    assert body["root_cause_service"] == "postgres-primary"
    assert len(body["recommended_mitigations"]) >= 2
    assert "STATUS UPDATE DRAFT" in body["answer"]
    assert "otel_spans" in body["suggested_sql"]
    assert "pgbouncer" in body["config_patch"]["target_file"].lower()
    assert "+max_client_conn = 250" in body["config_patch"]["diff"]

    span_exp = client.post(
        "/traces/explain",
        json={"trace_id": first_span["trace_id"], "span_id": first_span["span_id"]},
    )
    assert span_exp.status_code == 200
    assert span_exp.json()["share_of_trace_pct"] > 0

    log_exp = client.post(
        "/logs/explain",
        json={
            "sql": "SELECT service, duration_ms FROM otel_spans LIMIT 5",
            "row_count": 2,
            "sample_rows": [{"service": "payment-worker", "duration_ms": 640.0}],
        },
    )
    assert log_exp.status_code == 200
    assert "payment-worker" in log_exp.json()["summary"]

    assert sanitize_csv_cell("=HYPERLINK(\"http://x\")") == "'=HYPERLINK(\"http://x\")"
    assert sanitize_csv_cell("+SUM(A1)") == "'+SUM(A1)"
    assert sanitize_csv_cell("@cmd") == "'@cmd"
    assert sanitize_csv_cell("SEV-1") == "SEV-1"


def test_sql_sandbox_adversarial_vectors_and_chaos_matrix() -> None:
    for adv_sql in [
        "COPY otel_spans TO '/tmp/out.csv'",
        "ATTACH '/tmp/evil.db' AS evil",
        "PRAGMA table_info('otel_spans')",
        "SELECT * FROM sqlite_scan('/tmp/a.db', 't')",
        "SELECT * FROM users",
    ]:
        assert client.post("/logs/sql", json={"sql": adv_sql}).status_code == 400
        v = client.post("/logs/sql/verify", json={"sql": adv_sql})
        assert v.status_code == 200
        assert v.json()["allowed"] is False

    for scenario, expected_target in [
        ("redis_latency_spike", "redis-cache"),
        ("payment_gateway_502", "payment-worker"),
        ("cpu_throttling", "checkout-api"),
    ]:
        res = client.post("/chaos/inject", json={"scenario": scenario})
        assert res.status_code == 200
        assert res.json()["target_service"] == expected_target

    client.post("/chaos/inject", json={"scenario": "recover_all"})

@pytest.mark.parametrize(
    ("has_local_quota", "provider_code", "expected_status"),
    [
        (False, 200, "daily_quota_exhausted"),
        (True, 429, "provider_rate_limited"),
        (True, 503, "unavailable"),
        (True, 200, "answered"),
    ],
)
def test_logs_summary_reports_ai_status(monkeypatch, has_local_quota, provider_code, expected_status):
    commander = get_commander()
    monkeypatch.setattr(commander.settings, "openrouter_api_key", "test-key")
    monkeypatch.setattr(commander.settings, "openrouter_model", "openrouter/free")
    monkeypatch.setattr(commander, "_consume_demo_quota", lambda _: has_local_quota)

    provider_calls = []

    async def provider_post(*args, **kwargs):
        provider_calls.append(1)
        return httpx.Response(provider_code, json={"choices": [{"message": {"content": "Provider text."}}]})

    monkeypatch.setattr(httpx.AsyncClient, "post", provider_post)
    response = client.post(
        "/logs/explain",
        json={"sql": "SELECT service FROM otel_spans LIMIT 1", "row_count": 1,
              "sample_rows": [{"service": "checkout-api"}]},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["ai_status"] == expected_status
    assert len(provider_calls) == int(has_local_quota)
    if expected_status == "answered":
        assert payload["summary"] == "Provider text."
        assert payload["source"] == "openrouter_free"
    else:
        assert "checkout-api" in payload["summary"]
        assert payload["source"] == "deterministic_sql_summarizer"
