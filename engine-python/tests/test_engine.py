from fastapi.testclient import TestClient

from app.main import app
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
    assert rca.json()["root_cause_service"] == "postgres-primary"
    assert len(rca.json()["recommended_mitigations"]) >= 2
    assert "STATUS UPDATE DRAFT" in rca.json()["answer"]
    assert "otel_spans" in rca.json()["suggested_sql"]

    assert sanitize_csv_cell("=HYPERLINK(\"http://x\")") == "'=HYPERLINK(\"http://x\")"
    assert sanitize_csv_cell("+SUM(A1)") == "'+SUM(A1)"
    assert sanitize_csv_cell("SEV-1") == "SEV-1"
