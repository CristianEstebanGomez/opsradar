# Zero-Cost Production Deployment (`0 €/mes`)

For a verified GitHub Actions release, use the [production deployment guide](release.md). Oracle may reclaim idle free instances.

Deploy **OpsRadar + AI Incident Commander** on **Oracle Cloud Always Free ARM64** (`2 OCPU`, `12 GB RAM`) behind **Caddy 2 Automatic HTTPS**.

```bash
cp .env.example .env
# Set DOMAIN, CORS_ALLOWED_ORIGINS=https://your-domain, JWT_SECRET and POSTGRES_PASSWORD
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
```

Optional OpenTelemetry LGTM stack (`Grafana` at `:3000`):
```bash
docker compose --profile obs up -d
```
