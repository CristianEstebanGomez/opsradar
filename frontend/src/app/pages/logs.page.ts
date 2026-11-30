import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OpsApiService } from '../core/ops-api.service';
import { SqlLogQueryResponse } from '../core/models';

@Component({
  selector: 'app-logs-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="space-y-4">
      <section class="bg-[#101419] border border-[#242d3a] rounded p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 class="text-lg font-bold text-[#f3f5f7]">Zero-Trust DuckDB LogQL &amp; OTel Span Studio</h1>
            <p class="text-xs text-[#94a3b8]">
              sqlglot AST allowlisted SELECT over otel_spans &amp; structured_logs · External I/O locked &amp; 3s timeout
            </p>
          </div>

          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              (click)="applyPreset('errors')"
              class="px-2.5 py-1 rounded text-xs font-semibold bg-[#161c24] border border-[#242d3a] hover:border-[#f59e0b] text-[#f3f5f7] cursor-pointer"
            >
              5xx Root Spans
            </button>
            <button
              type="button"
              (click)="applyPreset('p99')"
              class="px-2.5 py-1 rounded text-xs font-semibold bg-[#161c24] border border-[#242d3a] hover:border-[#f59e0b] text-[#f3f5f7] cursor-pointer"
            >
              Avg Latency by Service
            </button>
            <button
              type="button"
              (click)="applyPreset('logs')"
              class="px-2.5 py-1 rounded text-xs font-semibold bg-[#161c24] border border-[#242d3a] hover:border-[#f59e0b] text-[#f3f5f7] cursor-pointer"
            >
              Recent Error Logs
            </button>
            <button
              type="button"
              (click)="testInjectionGuard()"
              class="px-2.5 py-1 rounded text-xs font-semibold bg-[#450a0a] border border-[#ef4444] text-[#fca5a5] hover:bg-[#7f1d1d] cursor-pointer"
            >
              Test Injection Block
            </button>
          </div>
        </div>

        <textarea
          rows="3"
          [(ngModel)]="sqlInput"
          aria-label="DuckDB Log SQL Editor"
          class="w-full bg-[#090b0e] border border-[#242d3a] rounded p-3 font-mono-num text-xs text-[#f3f5f7]"
        ></textarea>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-mono-num text-[#94a3b8]">
            Approved views: otel_spans, structured_logs · LIMIT clamped &lt;= 200
          </span>
          <button
            type="button"
            (click)="executeSql()"
            class="px-4 py-1.5 rounded text-xs font-bold bg-[#f59e0b] text-[#090b0e] hover:bg-[#fbbf24] cursor-pointer"
          >
            Execute Read-Only SQL
          </button>
        </div>

        @if (errorBanner()) {
          <div class="bg-[#450a0a] border border-[#ef4444] text-[#fca5a5] px-3 py-2 rounded text-xs font-mono-num">
            {{ errorBanner() }}
          </div>
        }
      </section>

      @if (result(); as res) {
        <section class="bg-[#101419] border border-[#242d3a] rounded overflow-hidden">
          <div class="px-3 py-2 bg-[#161c24] border-b border-[#242d3a] flex items-center justify-between text-xs font-mono-num">
            <span class="text-[#10b981] font-bold">{{ res.row_count }} row(s) returned</span>
            <span class="text-[#94a3b8]">DuckDB {{ res.query_ms }}ms</span>
          </div>
          <div class="overflow-x-auto max-h-[420px]">
            <table class="w-full text-left border-collapse text-xs font-mono-num">
              <thead>
                <tr class="bg-[#090b0e] border-b border-[#242d3a] text-[#94a3b8]">
                  @for (c of res.columns; track c) {
                    <th class="py-2 px-3">{{ c }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (row of res.rows; track $index) {
                  <tr class="border-b border-[#161c24] hover:bg-[#161c24]">
                    @for (c of res.columns; track c) {
                      <td class="py-1.5 px-3 text-[#e2e8f0] max-w-[340px] truncate">{{ row[c] }}</td>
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

  sqlInput =
    "SELECT trace_id, service, operation, duration_ms, status_code, error_message FROM otel_spans WHERE status = 'ERROR' ORDER BY duration_ms DESC LIMIT 20";
  readonly result = signal<SqlLogQueryResponse | null>(null);
  readonly errorBanner = signal<string | null>(null);

  ngOnInit(): void {
    void this.executeSql();
  }

  applyPreset(kind: 'errors' | 'p99' | 'logs'): void {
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
    this.sqlInput = "SELECT * FROM read_text('/etc/passwd')";
    await this.executeSql();
  }

  async executeSql(): Promise<void> {
    this.errorBanner.set(null);
    try {
      const res = await this.api.queryLogsSql(this.sqlInput);
      this.result.set(res);
    } catch (err: unknown) {
      this.errorBanner.set('Blocked by AST/DuckDB Sandbox (HTTP 400): ' + JSON.stringify((err as { error?: unknown })?.error ?? 'Disallowed SQL'));
    }
  }
}
