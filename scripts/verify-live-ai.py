"""Check that the deployed logs API obtains new text from OpenRouter."""
import json
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def main():
    origin = sys.argv[1]
    token = sys.stdin.readline().strip()
    if not re.fullmatch(r"https://[a-zA-Z0-9][a-zA-Z0-9.-]*", origin) or not re.fullmatch(r"[a-f0-9]{64}", token):
        raise SystemExit("Expected an HTTPS deployment origin and a reviewer token")

    opener = build_opener(NoRedirect())
    headers = {
        "Content-Type": "application/json",
        "Cookie": f"__Host-portfolio_preview={token}",
    }

    def post(path, payload):
        req = Request(origin + path, json.dumps(payload).encode(), headers, method="POST")
        with opener.open(req, timeout=30) as response:
            return json.load(response)

    sql = "SELECT service, duration_ms, status_code FROM otel_spans LIMIT 5"
    try:
        result = post("/api/v1/logs/sql", {"sql": sql})
        rows = result.get("rows")
        if not rows:
            raise SystemExit("The deployed SQL endpoint returned no sample rows")
        result = post("/api/v1/logs/explain", {"sql": f"{sql} /* {uuid4().hex[:8]} */", "rowCount": len(rows), "sampleRows": rows})
    except HTTPError as exc:
        raise SystemExit(f"Deployed OpsRadar API returned HTTP {exc.code}") from None
    except (URLError, TimeoutError, ValueError):
        raise SystemExit("The deployed OpsRadar API could not be read") from None

    if result.get("source") != "openrouter_free" or result.get("ai_status") != "answered" or not result.get("summary", "").strip():
        status = result.get("ai_status")
        if status not in {"daily_quota_exhausted", "provider_rate_limited", "unavailable"}:
            status = "unexpected_response"
        raise SystemExit(f"Live model response not confirmed: {status}")
    print("PASS OpsRadar: production logs API returned a fresh OpenRouter response")


if __name__ == "__main__":
    main()
