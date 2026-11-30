-- Resolve seeded incident #1 so the demo environment boots in a clean nominal production baseline.
UPDATE incidents
SET
    status = 'RESOLVED',
    mttr_seconds = 938,
    resolved_at = NOW() - INTERVAL '4 minutes',
    summary = 'Baseline historical postmortem: connection slots saturated on order_ledger lock affecting checkout-api; resolved via PgBouncer pool tuning.'
WHERE id = 1 AND status = 'OPEN';

INSERT INTO incident_timeline (incident_id, actor, event_type, message)
SELECT 1, 'sre-commander', 'RESOLVED', 'Baseline historical incident closed cleanly before live session start (MTTR 938s).'
WHERE EXISTS (SELECT 1 FROM incidents WHERE id = 1)
  AND NOT EXISTS (SELECT 1 FROM incident_timeline WHERE incident_id = 1 AND event_type = 'RESOLVED');
