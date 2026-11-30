# Zero-Cost Production Deployment (`0 €/mes`)

Deploy **OpsRadar + AI Incident Commander** on **Oracle Cloud Always Free ARM64** (`2–4 OCPU`, `12–24 GB RAM`) behind **Caddy 2 Automatic HTTPS**.

```bash
cp .env.example .env
# Update DOMAIN, JWT_SECRET (>= 32 chars), POSTGRES_PASSWORD, optional OPENROUTER_API_KEY
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
```

Optional OpenTelemetry LGTM stack (`Grafana` at `:3000`):
```bash
docker compose --profile obs up -d
```
