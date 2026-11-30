CREATE TABLE slo_definitions (
    id BIGSERIAL PRIMARY KEY,
    service_name VARCHAR(64) NOT NULL UNIQUE,
    availability_target_pct DOUBLE PRECISION NOT NULL,
    latency_p99_budget_ms DOUBLE PRECISION NOT NULL,
    error_budget_minutes_30d INTEGER NOT NULL,
    owner_team VARCHAR(64) NOT NULL
);

CREATE TABLE incidents (
    id BIGSERIAL PRIMARY KEY,
    title VARCHAR(180) NOT NULL,
    severity VARCHAR(16) NOT NULL,
    status VARCHAR(24) NOT NULL,
    root_service VARCHAR(64) NOT NULL,
    scenario VARCHAR(64) NOT NULL,
    summary TEXT,
    commander_username VARCHAR(80) NOT NULL,
    mttr_seconds INTEGER,
    opened_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_incidents_status_opened ON incidents (status, opened_at DESC);

CREATE TABLE incident_timeline (
    id BIGSERIAL PRIMARY KEY,
    incident_id BIGINT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    actor VARCHAR(80) NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE TABLE otlp_ingest_audit (
    id BIGSERIAL PRIMARY KEY,
    trace_id VARCHAR(64) NOT NULL,
    service_name VARCHAR(64) NOT NULL,
    operation VARCHAR(120) NOT NULL,
    status_code INTEGER NOT NULL,
    duration_ms DOUBLE PRECISION NOT NULL,
    ingested_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

INSERT INTO slo_definitions (service_name, availability_target_pct, latency_p99_budget_ms, error_budget_minutes_30d, owner_team)
VALUES
('api-gateway', 99.95, 180.0, 21, 'Edge Platform'),
('auth-service', 99.99, 95.0, 4, 'Identity & Zero-Trust'),
('checkout-api', 99.90, 250.0, 43, 'Core Commerce'),
('payment-worker', 99.95, 320.0, 21, 'Payments Ledger'),
('redis-cache', 99.99, 25.0, 4, 'Distributed State'),
('postgres-primary', 99.99, 90.0, 4, 'Core Storage');

INSERT INTO incidents (title, severity, status, root_service, scenario, summary, commander_username, mttr_seconds, opened_at, resolved_at)
VALUES
(
    'SEV-1: Hikari Pool Exhaustion on postgres-primary',
    'SEV-1',
    'OPEN',
    'postgres-primary',
    'db_pool_exhaustion',
    'Baseline post-spike investigation: connection slots saturated on order_ledger lock affecting checkout-api.',
    'sre-commander',
    NULL,
    NOW() - INTERVAL '14 minutes',
    NULL
),
(
    'SEV-2: Redis BGSAVE Fork Latency Surge on auth-service',
    'SEV-2',
    'RESOLVED',
    'redis-cache',
    'redis_latency_spike',
    'Synchronous RDB snapshot caused 450ms auth token stalls; mitigated by disabling save during peak hours.',
    'sre-commander',
    412,
    NOW() - INTERVAL '2 days',
    NOW() - INTERVAL '2 days' + INTERVAL '412 seconds'
);

INSERT INTO incident_timeline (incident_id, actor, event_type, message)
VALUES
(1, 'alertmanager', 'TRIGGERED', 'Error budget burn rate exceeded 14.4x on checkout-api & api-gateway'),
(1, 'otel-correlator', 'TRACE_DETECTED', 'Root failure signature localized on postgres-primary (pool_timeout=3000ms)'),
(2, 'sre-commander', 'MITIGATED', 'Executed CONFIG SET save "" on redis-cache primary; p99 recovered from 218ms to 11ms'),
(2, 'sre-commander', 'RESOLVED', 'Verified 30m clean SLO compliance and closed incident (MTTR 6m 52s)');
