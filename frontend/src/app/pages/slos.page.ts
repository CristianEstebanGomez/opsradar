import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OpsApiService } from '../core/ops-api.service';
import { ServiceNode, SloDefinitionView } from '../core/models';

@Component({
  selector: 'app-slos-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="space-y-4">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <!-- SLO Definitions vs Live Burn -->
        <section class="lg:col-span-7 bg-[#101419] border border-[#242d3a] rounded overflow-hidden">
          <div class="px-4 py-3 border-b border-[#242d3a] bg-[#161c24] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 class="text-base font-bold text-[#f3f5f7]">SLO Error Budgets &amp; Compliance Matrix</h1>
              <p class="text-xs text-[#94a3b8]">PostgreSQL Flyway slo_definitions compared against real-time topology p99</p>
            </div>
            <button
              type="button"
              (click)="testGraphqlBatch()"
              class="px-3 py-1.5 rounded text-xs font-bold bg-[#161c24] border border-[#f59e0b] text-[#f59e0b] hover:bg-[#f59e0b] hover:text-[#090b0e] cursor-pointer"
            >
              Verify GraphQL &#64;BatchMapping
            </button>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-xs font-mono-num">
              <thead>
                <tr class="border-b border-[#242d3a] bg-[#090b0e] text-[#94a3b8]">
                  <th class="py-2 px-3">Service</th>
                  <th class="py-2 px-3">Owner</th>
                  <th class="py-2 px-3 text-right">Target Avail</th>
                  <th class="py-2 px-3 text-right">Budget p99</th>
                  <th class="py-2 px-3 text-right">Live p99</th>
                  <th class="py-2 px-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                @for (slo of slos(); track slo.id) {
                  <tr class="border-b border-[#161c24]">
                    <td class="py-2 px-3 font-bold text-[#f3f5f7]">{{ slo.serviceName }}</td>
                    <td class="py-2 px-3 text-[#94a3b8]">{{ slo.ownerTeam }}</td>
                    <td class="py-2 px-3 text-right">{{ slo.availabilityTargetPct }}%</td>
                    <td class="py-2 px-3 text-right">{{ slo.latencyP99BudgetMs }}ms</td>
                    <td class="py-2 px-3 text-right text-[#f59e0b]">
                      {{ liveNode(slo.serviceName)?.p99_ms ?? '—' }}ms
                    </td>
                    <td class="py-2 px-3 text-right">
                      <span
                        class="px-2 py-0.5 rounded text-[10px] font-bold"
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
        <section class="lg:col-span-5 bg-[#101419] border border-[#242d3a] rounded p-4 space-y-3">
          <h2 class="text-base font-bold text-[#f3f5f7]">Custom OTLP Span Ingestor</h2>
          <p class="text-xs text-[#94a3b8]">
            Push synthetic OTel spans directly into the DuckDB warehouse and PostgreSQL otlp_ingest_audit table
          </p>

          <div class="space-y-2 text-xs">
            <label class="block">
              <span class="text-[#94a3b8] font-semibold">Service</span>
              <select
                [(ngModel)]="spanService"
                class="mt-1 w-full bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5 text-[#f3f5f7]"
              >
                <option value="checkout-api">checkout-api</option>
                <option value="payment-worker">payment-worker</option>
                <option value="postgres-primary">postgres-primary</option>
                <option value="redis-cache">redis-cache</option>
              </select>
            </label>
            <label class="block">
              <span class="text-[#94a3b8] font-semibold">Operation</span>
              <input
                type="text"
                [(ngModel)]="spanOp"
                class="mt-1 w-full bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5 font-mono-num text-[#f3f5f7]"
              />
            </label>
            <div class="grid grid-cols-2 gap-2">
              <label class="block">
                <span class="text-[#94a3b8] font-semibold">Duration (ms)</span>
                <input
                  type="number"
                  [(ngModel)]="spanDur"
                  class="mt-1 w-full bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5 font-mono-num text-[#f3f5f7]"
                />
              </label>
              <label class="block">
                <span class="text-[#94a3b8] font-semibold">HTTP Status</span>
                <input
                  type="number"
                  [(ngModel)]="spanCode"
                  class="mt-1 w-full bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5 font-mono-num text-[#f3f5f7]"
                />
              </label>
            </div>
            <label class="block">
              <span class="text-[#94a3b8] font-semibold">Error Message (optional)</span>
              <input
                type="text"
                [(ngModel)]="spanErr"
                class="mt-1 w-full bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5 font-mono-num text-[#f3f5f7]"
              />
            </label>
            <button
              type="button"
              (click)="sendOtlpSpan()"
              class="w-full px-3 py-1.5 rounded font-bold bg-[#f59e0b] text-[#090b0e] hover:bg-[#fbbf24] cursor-pointer"
            >
              Ingest OTLP Span
            </button>
          </div>

          @if (statusBanner()) {
            <div class="bg-[#064e3b] border border-[#10b981] text-[#6ee7b7] px-3 py-2 rounded text-xs font-mono-num">
              {{ statusBanner() }}
            </div>
          }
        </section>
      </div>
    </div>
  `,
})
export class SlosPageComponent implements OnInit {
  private readonly api = inject(OpsApiService);

  readonly slos = signal<SloDefinitionView[]>([]);
  readonly nodes = signal<ServiceNode[]>([]);
  readonly statusBanner = signal<string | null>(null);

  spanService = 'payment-worker';
  spanOp = 'POST /acquirer/authorize';
  spanDur = 640;
  spanCode = 502;
  spanErr = 'Socket timeout calling PSP';

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    const [sloList, topo] = await Promise.all([this.api.listSlos(), this.api.getTopology()]);
    this.slos.set(sloList);
    this.nodes.set(topo.nodes);
  }

  liveNode(service: string): ServiceNode | undefined {
    return this.nodes().find((n) => n.service === service);
  }

  isBreaching(slo: SloDefinitionView): boolean {
    const n = this.liveNode(slo.serviceName);
    return !!n && n.p99_ms > slo.latencyP99BudgetMs;
  }

  sloStatusClass(slo: SloDefinitionView): string {
    return this.isBreaching(slo) ? 'bg-[#450a0a] text-[#fca5a5]' : 'bg-[#064e3b] text-[#6ee7b7]';
  }

  async sendOtlpSpan(): Promise<void> {
    const res = await this.api.ingestSpan({
      service: this.spanService,
      operation: this.spanOp,
      durationMs: Number(this.spanDur),
      statusCode: Number(this.spanCode),
      errorMessage: this.spanErr.trim() || undefined,
    });
    this.statusBanner.set(
      `Indexed ${res.trace_id} (${res.service}) -> total spans in DuckDB: ${res.indexed_total_spans}`,
    );
  }

  async testGraphqlBatch(): Promise<void> {
    const t0 = performance.now();
    await this.api.fetchGraphqlIncidents();
    this.statusBanner.set(`GraphQL @BatchMapping hydrated incidents & timelines in ${(performance.now() - t0).toFixed(1)} ms`);
  }
}
