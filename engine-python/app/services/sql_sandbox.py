from __future__ import annotations

import threading
import time
from typing import Any

import duckdb
import pyarrow as pa
import sqlglot
from sqlglot import exp

ALLOWED_TABLES: frozenset[str] = frozenset({"otel_spans", "structured_logs"})

BLOCKED_NODE_TYPES: tuple[type[exp.Expression], ...] = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.Create,
    exp.Alter,
    exp.Command,
    exp.Pragma,
    exp.Attach,
    exp.Detach,
    exp.Copy,
)

BLOCKED_FUNCTIONS: frozenset[str] = frozenset(
    {
        "read_csv",
        "read_csv_auto",
        "read_parquet",
        "read_json",
        "read_json_auto",
        "read_text",
        "read_blob",
        "glob",
        "getenv",
        "http_get",
        "sqlite_scan",
        "postgres_scan",
        "duckdb_secrets",
        "duckdb_settings",
        "pragma_table_info",
    }
)

_DUCKDB_LOCK = threading.Lock()


def validate_safe_sql(raw_sql: str, max_rows: int = 200) -> str:
    """Enforce read-only SELECT AST rules over approved OTel/Log views via sqlglot."""
    cleaned = raw_sql.strip().rstrip(";").strip()
    if not cleaned:
        raise ValueError("SQL query cannot be empty.")

    try:
        statements = sqlglot.parse(cleaned, read="duckdb")
    except Exception as exc:
        raise ValueError(f"SQL syntax error: {exc}") from exc

    if len(statements) != 1 or statements[0] is None:
        raise ValueError("Exactly one SELECT statement is permitted per query.")

    tree = statements[0]
    if not isinstance(tree, (exp.Select, exp.Union)):
        raise ValueError("Only read-only SELECT queries are permitted in the Log SQL sandbox.")

    for blocked in BLOCKED_NODE_TYPES:
        if tree.find(blocked) is not None:
            raise ValueError(f"Disallowed SQL operation: {blocked.__name__}")

    for fn in tree.find_all((exp.Anonymous, exp.Func)):
        name = (fn.sql_name() or "").lower()
        if name in BLOCKED_FUNCTIONS:
            raise ValueError(f"External or system function '{name}' is blocked.")

    cte_names = {cte.alias_or_name.lower() for cte in tree.find_all(exp.CTE) if cte.alias_or_name}
    for tbl in tree.find_all(exp.Table):
        tbl_name = (tbl.name or "").lower()
        if tbl.db or tbl.catalog:
            raise ValueError("Cross-database or attached schema qualifiers are forbidden.")
        if tbl_name not in ALLOWED_TABLES and tbl_name not in cte_names:
            allowed = ", ".join(sorted(ALLOWED_TABLES))
            raise ValueError(f"Unknown or unapproved table '{tbl.name}'. Approved views: {allowed}")

    # Enforce hard LIMIT <= max_rows
    existing_limit = tree.args.get("limit")
    if isinstance(existing_limit, exp.Limit) and existing_limit.expression is not None:
        try:
            n = int(existing_limit.expression.this)
            if n > max_rows:
                tree.set("limit", exp.Limit(expression=exp.Literal.number(max_rows)))
        except (ValueError, TypeError):
            tree.set("limit", exp.Limit(expression=exp.Literal.number(max_rows)))
    elif isinstance(tree, exp.Select):
        tree.set("limit", exp.Limit(expression=exp.Literal.number(max_rows)))

    return tree.sql(dialect="duckdb")


def execute_sandboxed_duckdb(
    raw_sql: str,
    tables: dict[str, pa.Table],
    memory_limit: str = "256MB",
    timeout_sec: float = 3.0,
    max_rows: int = 200,
) -> tuple[str, list[str], list[dict[str, Any]], bool, float]:
    """Validate SQL AST and execute inside locked in-memory DuckDB instance."""
    validated_sql = validate_safe_sql(raw_sql, max_rows=max_rows)
    t0 = time.perf_counter()

    with _DUCKDB_LOCK:
        con = duckdb.connect(database=":memory:")
        timer = threading.Timer(timeout_sec, con.interrupt)
        timer.daemon = True
        try:
            con.execute(f"SET memory_limit='{memory_limit}'")
            con.execute("SET threads=1")
            con.execute("SET enable_external_access=false")
            con.execute("SET lock_configuration=true")

            for view_name, arrow_tbl in tables.items():
                con.register(view_name, arrow_tbl)

            timer.start()
            cursor = con.execute(validated_sql)
            cols = [desc[0] for desc in (cursor.description or [])]
            fetched = cursor.fetchmany(max_rows + 1)
            truncated = len(fetched) > max_rows
            rows_raw = fetched[:max_rows]
            rows = [dict(zip(cols, row, strict=False)) for row in rows_raw]
        except duckdb.InterruptException as exc:
            raise TimeoutError(f"SQL query exceeded {timeout_sec}s sandbox timeout.") from exc
        finally:
            timer.cancel()
            con.close()

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    return validated_sql, cols, rows, truncated, elapsed_ms
