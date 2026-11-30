# Security Policy — OpsRadar

## Key Threat Controls

1. **Dual-Layer DuckDB SQL Sandbox:** Every user log query in `/api/v1/logs/sql` passes `sqlglot` AST verification (single `SELECT`, allowlisted views `otel_spans` / `structured_logs`, blocked file/network/pragma calls, enforced `LIMIT <= 200`) BEFORE entering a locked DuckDB connection (`enable_external_access = false`, `lock_configuration = true`, `memory_limit = 256MB`, `3s` `con.interrupt` timeout).
2. **AI Prompt/Quota Guard & Server Key Hygiene:** OpenRouter server keys never leak to browsers; client BYOK `X-OpenRouter-Key` headers stay in volatile memory; server `:free` tier enforces daily Redis IP quotas (`COPILOT_DEMO_DAILY_LIMIT`) and blocks paid models unless explicitly opted in.
3. **Authentication & RBAC:** Demo SRE Commander JWT (`HS256`) guards chaos fault injection (`POST /api/v1/chaos/inject`), incident lifecycle transitions (`PATCH /api/v1/incidents/{id}/status`), AI RCA runs, and timeline notes.
4. **Rate Limiting (`Redis` + in-memory fallback):** Buckets `read` (`3000/min`, including anonymous read-only `POST /graphql`), `write` (`45/min`), and `compute` (`30/min`), emitting `429 RATE_LIMIT_EXCEEDED` + `Retry-After`.
5. **Export Sanitization:** CSV downloads escape leading `=`, `+`, `-`, `@`, `\t`, `\r` characters (`CWE-1236`).
