import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { OpsApiService } from '../core/ops-api.service';
import { ExplainLogsResponse, SqlLogQueryResponse, SqlVerifyResponse } from '../core/models';

@Component({
  selector: 'app-logs-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="space-y-4">
      <section class="bg-[#ffffff] border border-[#d0d1cc] rounded p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 class="text-lg font-semibold text-[#18191b]">Zero-Trust DuckDB LogQL &amp; OTel Span Studio</h1>
            <p class="text-xs text-[#55585e]">
              sqlglot AST allowlisted SELECT over otel_spans &amp; structured_logs · External I/O locked &amp; 3s timeout
            </p>
          </div>

          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              (click)="applyPreset('errors')"
              class="px-2.5 py-1 rounded text-xs font-semibold bg-[#f8f8f6] border border-[#d0d1cc] hover:border-[#c2501b] text-[#18191b] cursor-pointer"
            >
              5xx Root Spans
            </button>
            <button
              type="button"
              (click)="applyPreset('p99')"
              class="px-2.5 py-1 rounded text-xs font-semibold bg-[#f8f8f6] border border-[#d0d1cc] hover:border-[#c2501b] text-[#18191b] cursor-pointer"
            >
              Avg Latency by Service
            </button>
            <button
              type="button"
              (click)="applyPreset('logs')"
              class="px-2.5 py-1 rounded text-xs font-semibold bg-[#f8f8f6] border border-[#d0d1cc] hover:border-[#c2501b] text-[#18191b] cursor-pointer"
            >
              Recent Error Logs
            </button>
            <button
              type="button"
              (click)="testInjectionGuard()"
              class="px-2.5 py-1 rounded text-xs font-semibold bg-[#18191b] text-[#ffffff] hover:bg-[#33363b] cursor-pointer"
            >
              Verify SQL Injection Guard
            </button>
          </div>
        </div>

        <textarea
          rows="3"
          [(ngModel)]="sqlInput"
          aria-label="DuckDB Log SQL Editor"
          class="w-full bg-[#f8f8f6] border border-[#d0d1cc] rounded p-3 font-mono-num text-xs text-[#18191b]"
        ></textarea>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2 text-xs font-mono-num text-[#55585e]">
            <span>Views:</span>
            <button
              type="button"
              (click)="applyPreset('errors')"
              class="px-2 py-0.5 rounded bg-[#e4e4e0] text-[#18191b] cursor-pointer"
            >
              otel_spans
            </button>
            <button
              type="button"
              (click)="applyPreset('logs')"
              class="px-2 py-0.5 rounded bg-[#e4e4e0] text-[#18191b] cursor-pointer"
            >
              structured_logs
            </button>
            <span>· LIMIT clamped &lt;= 200</span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            @if (result(); as res) {
              <button
                type="button"
                (click)="summarizeWithAi(res)"
                class="px-3 py-1.5 rounded text-xs font-semibold border border-[#18191b] bg-[#f8f8f6] hover:bg-[#e4e4e0] text-[#18191b] cursor-pointer"
              >
                Summarize Result with AI
              </button>
              <button
                type="button"
                (click)="exportResultCsv()"
                class="px-3 py-1.5 rounded text-xs font-semibold border border-[#d0d1cc] bg-[#ffffff] hover:border-[#18191b] text-[#18191b] cursor-pointer"
              >
                Export Table CSV
              </button>
            }
            <button
              type="button"
              (click)="executeSql()"
              class="px-4 py-1.5 rounded text-xs font-semibold bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] cursor-pointer"
            >
              Execute Read-Only SQL
            </button>
          </div>
        </div>

        @if (guardReport(); as gr) {
          <div
            class="px-3.5 py-2.5 rounded text-xs font-mono-num border"
            [class]="
              gr.allowed
                ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#157f56]'
                : 'bg-[#fffbeb] border-[#fde68a] text-[#b45309]'
            "
          >
            <strong>AST Sandbox Verifier ({{ gr.allowed ? 'ALLOWED' : 'BLOCKED SAFELY' }}):</strong> {{ gr.reason }}
          </div>
        }

        @if (aiSummary(); as ai) {
          <div class="bg-[#18191b] text-[#eeeeec] rounded p-3.5 text-xs space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2 font-mono-num text-[11px]">
              <strong class="text-[#ffffff]" role="status">
                @switch (ai.ai_status) {
                  @case ('daily_quota_exhausted') { Local summary · Daily AI quota used. Try again after midnight UTC. }
                  @case ('provider_rate_limited') { Local summary · AI provider rate limit reached. Try again later. }
                  @default {
                    {{ ai.source === 'deterministic_sql_summarizer' ? 'Local summary · AI unavailable' : 'AI summary · OpenRouter' }}
                  }
                }
              </strong>
              <button
                type="button"
                (click)="runNextSql(ai.next_sql)"
                class="px-2.5 py-1 rounded bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] cursor-pointer"
              >
                Run Suggested Drill-Down SQL &rarr;
              </button>
            </div>
            <p class="leading-relaxed text-[#f8f8f6]">{{ ai.summary }}</p>
          </div>
        }

        @if (errorBanner()) {
          <div class="bg-[#fef2f2] border border-[#fecaca] text-[#c81e1e] px-3.5 py-2.5 rounded text-xs font-mono-num">
            {{ errorBanner() }}
          </div>
        }
      </section>

      @if (result(); as res) {
        <section class="bg-[#ffffff] border border-[#d0d1cc] rounded overflow-hidden">
          <div class="px-4 py-2.5 bg-[#e4e4e0] border-b border-[#d0d1cc] flex items-center justify-between text-xs font-mono-num">
            <span class="text-[#157f56] font-semibold">{{ res.row_count }} row(s) returned</span>
            <span class="text-[#55585e]">DuckDB {{ res.query_ms }}ms</span>
          </div>
          <div class="overflow-x-auto max-h-[450px]">
            <table class="w-full text-left border-collapse text-xs font-mono-num">
              <thead>
                <tr class="bg-[#f8f8f6] border-b border-[#d0d1cc] text-[#55585e]">
                  @for (c of res.columns; track c) {
                    <th class="py-2 px-3">{{ c }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of res.rows; track $index) {
                  <tr class="border-b border-[#eeeeec] hover:bg-[#f8f8f6]">
                    @for (c of res.columns; track c) {
                      <td class="py-2 px-3 text-[#18191b] max-w-[360px] truncate">{{ row[c] }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    </div>
  `,
})
export class LogsPageComponent implements OnInit {
  private readonly api = inject(OpsApiService);
  private readonly route = inject(ActivatedRoute);

  sqlInput =
    "SELECT trace_id, service, operation, duration_ms, status_code, error_message FROM otel_spans WHERE status = 'ERROR' ORDER BY duration_ms DESC LIMIT 20";
  readonly result = signal<SqlLogQueryResponse | null>(null);
  readonly guardReport = signal<SqlVerifyResponse | null>(null);
  readonly aiSummary = signal<ExplainLogsResponse | null>(null);
  readonly errorBanner = signal<string | null>(null);

  ngOnInit(): void {
    const qSql = this.route.snapshot.queryParamMap.get('sql');
    if (qSql && qSql.trim().length >= 8) {
      this.sqlInput = qSql.trim();
    }
    void this.executeSql();
  }

  applyPreset(kind: 'errors' | 'p99' | 'logs'): void {
    this.guardReport.set(null);
    if (kind === 'errors') {
      this.sqlInput =
        "SELECT trace_id, service, operation, duration_ms, status_code, error_message FROM otel_spans WHERE status = 'ERROR' ORDER BY duration_ms DESC LIMIT 20";
    } else if (kind === 'p99') {
      this.sqlInput =
        'SELECT service, COUNT(*) AS spans, ROUND(AVG(duration_ms), 2) AS avg_ms, ROUND(MAX(duration_ms), 2) AS max_ms FROM otel_spans GROUP BY service ORDER BY avg_ms DESC';
    } else {
      this.sqlInput =
        "SELECT timestamp, service, status_code, latency_ms, message FROM structured_logs WHERE level = 'ERROR' ORDER BY timestamp DESC LIMIT 25";
    }
    void this.executeSql();
  }

  async testInjectionGuard(): Promise<void> {
    this.errorBanner.set(null);
    this.sqlInput = "SELECT * FROM read_text('/etc/passwd')";
    try {
      const verdict = await this.api.verifyLogsSql(this.sqlInput);
      this.guardReport.set(verdict);
    } catch (err: unknown) {
      this.errorBanner.set('AST Verifier check failed: ' + ((err as { message?: string })?.message ?? 'Error'));
    }
  }

  async executeSql(): Promise<void> {
    this.errorBanner.set(null);
    this.guardReport.set(null);
    this.aiSummary.set(null);
    try {
      const res = await this.api.queryLogsSql(this.sqlInput);
      this.result.set(res);
    } catch (err: unknown) {
      this.errorBanner.set(
        'Query rejected by DuckDB/sqlglot AST sandbox: ' +
          JSON.stringify((err as { error?: unknown })?.error ?? 'Disallowed SQL'),
      );
    }
  }

  async summarizeWithAi(res: SqlLogQueryResponse): Promise<void> {
    this.errorBanner.set(null);
    try {
      const exp = await this.api.explainLogs(res.validated_sql, res.row_count, res.rows.slice(0, 8));
      this.aiSummary.set(exp);
    } catch {
      this.errorBanner.set('Could not summarize SQL output with AI.');
    }
  }

  async runNextSql(sql: string): Promise<void> {
    this.sqlInput = sql;
    await this.executeSql();
  }

  exportResultCsv(): void {
    const res = this.result();
    if (!res || res.rows.length === 0) return;
    const esc = (v: unknown) => {
      let s = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    const lines = [
      res.columns.map(esc).join(','),
      ...res.rows.map((row) => res.columns.map((c) => esc(row[c])).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'opsradar_logql_export.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
}
