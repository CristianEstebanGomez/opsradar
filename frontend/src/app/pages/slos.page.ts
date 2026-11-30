import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { OpsApiService } from '../core/ops-api.service';
import { GraphqlIncidentItem, ServiceNode, SloDefinitionView } from '../core/models';

@Component({
  selector: 'app-slos-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="space-y-4">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <!-- SLO Definitions vs Live Burn -->
        <section class="lg:col-span-7 bg-[#ffffff] border border-[#d0d1cc] rounded overflow-hidden">
          <div class="px-4 py-3 border-b border-[#d0d1cc] bg-[#e4e4e0] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 class="text-base font-semibold text-[#18191b]">SLO Error Budgets &amp; Compliance Matrix</h1>
              <p class="text-xs text-[#55585e]">PostgreSQL Flyway slo_definitions measured against live topology p99</p>
            </div>
            <button
              type="button"
              (click)="testGraphqlBatch()"
              class="px-3 py-1.5 rounded text-xs font-semibold bg-[#18191b] text-[#ffffff] hover:bg-[#33363b] cursor-pointer"
            >
              Inspect GraphQL &#64;BatchMapping
            </button>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-xs font-mono-num">
              <thead>
                <tr class="border-b border-[#d0d1cc] bg-[#f8f8f6] text-[#55585e]">
                  <th class="py-2.5 px-3">Service</th>
                  <th class="py-2.5 px-3">Owner</th>
                  <th class="py-2.5 px-3 text-right">Target</th>
                  <th class="py-2.5 px-3 text-right">Budget p99</th>
                  <th class="py-2.5 px-3 text-right">Live p99</th>
                  <th class="py-2.5 px-3 text-right">State</th>
                </tr>
              </thead>
              <tbody>
                @for (slo of slos(); track slo.id) {
                  <tr class="border-b border-[#eeeeec]">
                    <td class="py-2.5 px-3 font-semibold text-[#18191b]">{{ slo.serviceName }}</td>
                    <td class="py-2.5 px-3 text-[#55585e]">{{ slo.ownerTeam }}</td>
                    <td class="py-2.5 px-3 text-right">{{ slo.availabilityTargetPct }}%</td>
                    <td class="py-2.5 px-3 text-right">{{ slo.latencyP99BudgetMs }}ms</td>
                    <td
                      class="py-2.5 px-3 text-right font-semibold"
                      [class]="isBreaching(slo) ? 'text-[#c81e1e]' : 'text-[#18191b]'"
                    >
                      {{ liveNode(slo.serviceName)?.p99_ms ?? '—' }}ms
                    </td>
                    <td class="py-2.5 px-3 text-right">
                      <span
                        class="px-2 py-0.5 rounded text-[10px] font-semibold border"
                        [class]="sloStatusClass(slo)"
                      >
                        {{ isBreaching(slo) ? 'BREACH' : 'WITHIN SLO' }}
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <!-- Custom OTLP Span Ingestor -->
        <section class="lg:col-span-5 bg-[#ffffff] border border-[#d0d1cc] rounded p-4 space-y-3">
          <h2 class="text-base font-semibold text-[#18191b]">Custom OTLP Span Ingestor</h2>
          <p class="text-xs text-[#55585e]">
            Push synthetic OTel spans directly into the DuckDB warehouse and PostgreSQL otlp_ingest_audit table
          </p>

          <div class="space-y-2.5 text-xs">
            <label class="block">
              <span class="text-[#55585e] font-semibold">Service</span>
              <select
                [(ngModel)]="spanService"
                class="mt-1 w-full bg-[#f8f8f6] border border-[#d0d1cc] rounded px-2.5 py-1.5 text-[#18191b]"
              >
                <option value="checkout-api">checkout-api</option>
                <option value="payment-worker">payment-worker</option>
                <option value="postgres-primary">postgres-primary</option>
                <option value="redis-cache">redis-cache</option>
              </select>
            </label>
            <label class="block">
              <span class="text-[#55585e] font-semibold">Operation</span>
              <input
                type="text"
                [(ngModel)]="spanOp"
                class="mt-1 w-full bg-[#f8f8f6] border border-[#d0d1cc] rounded px-2.5 py-1.5 font-mono-num text-[#18191b]"
              />
            </label>
            <div class="grid grid-cols-2 gap-2">
              <label class="block">
                <span class="text-[#55585e] font-semibold">Duration (ms)</span>
                <input
                  type="number"
                  [(ngModel)]="spanDur"
                  class="mt-1 w-full bg-[#f8f8f6] border border-[#d0d1cc] rounded px-2.5 py-1.5 font-mono-num text-[#18191b]"
                />
              </label>
              <label class="block">
                <span class="text-[#55585e] font-semibold">HTTP Status</span>
                <input
                  type="number"
                  [(ngModel)]="spanCode"
                  class="mt-1 w-full bg-[#f8f8f6] border border-[#d0d1cc] rounded px-2.5 py-1.5 font-mono-num text-[#18191b]"
                />
              </label>
            </div>
            <label class="block">
              <span class="text-[#55585e] font-semibold">Error Message (optional)</span>
              <input
                type="text"
                [(ngModel)]="spanErr"
                class="mt-1 w-full bg-[#f8f8f6] border border-[#d0d1cc] rounded px-2.5 py-1.5 font-mono-num text-[#18191b]"
              />
            </label>
            <button
              type="button"
              (click)="sendOtlpSpan()"
              class="w-full px-3 py-2 rounded font-semibold bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] cursor-pointer"
            >
              Ingest OTLP Span
            </button>
          </div>

          @if (statusBanner()) {
            <div class="bg-[#ecfdf5] border border-[#a7f3d0] text-[#157f56] px-3 py-2.5 rounded text-xs font-mono-num space-y-2">
              <div>{{ statusBanner() }}</div>
              @if (lastTraceId()) {
                <button
                  type="button"
                  (click)="queryTraceInLogs(lastTraceId()!)"
                  class="px-2.5 py-1 rounded bg-[#18191b] text-[#ffffff] cursor-pointer"
                >
                  Inspect {{ lastTraceId() }} in DuckDB LogQL &rarr;
                </button>
              }
            </div>
          }
        </section>
      </div>

      @if (gqlIncidents().length > 0) {
        <section class="bg-[#18191b] text-[#eeeeec] rounded p-4 space-y-2">
          <div class="flex items-center justify-between text-xs font-mono-num">
            <span class="font-semibold text-[#ffffff]">
              GraphQL &#64;BatchMapping Hydrated Output ({{ gqlIncidents().length }} cases, single batched SQL query)
            </span>
            <span class="text-[#d0d1cc]">Zero N+1 DataLoader Pattern</span>
          </div>
          <pre class="text-[11px] font-mono-num text-[#d0d1cc] max-h-56 overflow-y-auto whitespace-pre-wrap">{{ gqlIncidents() | json }}</pre>
        </section>
      }
    </div>
  `,
})
export class SlosPageComponent implements OnInit {
  private readonly api = inject(OpsApiService);
  private readonly router = inject(Router);

  readonly slos = signal<SloDefinitionView[]>([]);
  readonly nodes = signal<ServiceNode[]>([]);
  readonly gqlIncidents = signal<GraphqlIncidentItem[]>([]);
  readonly statusBanner = signal<string | null>(null);
  readonly lastTraceId = signal<string | null>(null);

  spanService = 'payment-worker';
  spanOp = 'POST /acquirer/authorize';
  spanDur = 640;
  spanCode = 502;
  spanErr = 'Socket timeout calling PSP';

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const [sloList, topo] = await Promise.all([this.api.listSlos(), this.api.getTopology()]);
      this.slos.set(sloList);
      this.nodes.set(topo.nodes);
    } catch {
      this.statusBanner.set('Failed to load SLO compliance definitions.');
    }
  }

  liveNode(service: string): ServiceNode | undefined {
    return this.nodes().find((n) => n.service === service);
  }

  isBreaching(slo: SloDefinitionView): boolean {
    const n = this.liveNode(slo.serviceName);
    return !!n && n.p99_ms > slo.latencyP99BudgetMs;
  }

  sloStatusClass(slo: SloDefinitionView): string {
    return this.isBreaching(slo)
      ? 'bg-[#fef2f2] text-[#c81e1e] border-[#fecaca]'
      : 'bg-[#ecfdf5] text-[#157f56] border-[#a7f3d0]';
  }

  async sendOtlpSpan(): Promise<void> {
    try {
      const res = await this.api.ingestSpan({
        service: this.spanService,
        operation: this.spanOp,
        durationMs: Number(this.spanDur),
        statusCode: Number(this.spanCode),
        errorMessage: this.spanErr.trim() || undefined,
      });
      this.lastTraceId.set(res.trace_id);
      this.statusBanner.set(
        `Indexed ${res.trace_id} (${res.service}) -> total spans in DuckDB: ${res.indexed_total_spans}`,
      );
    } catch {
      this.statusBanner.set('OTLP span ingestion failed.');
    }
  }

  async testGraphqlBatch(): Promise<void> {
    const t0 = performance.now();
    const res = await this.api.fetchGraphqlIncidents();
    this.gqlIncidents.set(res.incidents);
    this.statusBanner.set(`GraphQL @BatchMapping hydrated incidents & timelines in ${(performance.now() - t0).toFixed(1)} ms`);
  }

  queryTraceInLogs(traceId: string): void {
    const sql = `SELECT trace_id, service, operation, duration_ms, status_code, error_message FROM otel_spans WHERE trace_id = '${traceId}' LIMIT 20`;
    void this.router.navigate(['/logs'], { queryParams: { sql } });
  }
}
