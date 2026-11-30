import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import * as echarts from 'echarts';
import { OpsApiService } from '../core/ops-api.service';
import { IncidentView, TopologySnapshotResponse } from '../core/models';
import { EchartPanelComponent } from '../shared/echart-panel.component';
import { TopologyCanvasComponent } from '../shared/topology-canvas.component';

@Component({
  selector: 'app-war-room-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TopologyCanvasComponent, EchartPanelComponent],
  template: `
    <div class="space-y-4">
      <!-- Tactical Control Strip -->
      <section class="bg-[#101419] border border-[#242d3a] rounded p-3 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-3">
          <div class="flex items-center gap-2">
            <span
              class="px-2.5 py-1 rounded text-xs font-mono-num font-bold border"
              [class]="overallBadgeClass(topology()?.overall_status ?? 'HEALTHY')"
            >
              MESH: {{ topology()?.overall_status ?? 'CONNECTING' }}
            </span>
            <span class="text-xs font-mono-num text-[#94a3b8]">
              {{ topology()?.compute_ms ?? 0 }}ms · {{ sseLive() ? 'SSE LIVE' : 'PAUSED' }}
            </span>
          </div>

          <button
            type="button"
            (click)="toggleSse()"
            class="px-2.5 py-1 rounded text-xs font-semibold border border-[#242d3a] bg-[#161c24] hover:border-[#f59e0b] text-[#f3f5f7] cursor-pointer"
          >
            {{ sseLive() ? 'Pause Radar Stream' : 'Resume Radar Stream' }}
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <select
            [(ngModel)]="selectedScenario"
            aria-label="Chaos fault scenario"
            class="bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5 text-xs font-semibold text-[#f3f5f7] cursor-pointer"
          >
            <option value="db_pool_exhaustion">Chaos: DB Pool Exhaustion (SEV-1)</option>
            <option value="redis_latency_spike">Chaos: Redis Eviction Spike (SEV-2)</option>
            <option value="payment_gateway_502">Chaos: Payment Gateway 502 (SEV-1)</option>
            <option value="cpu_throttling">Chaos: Checkout CPU Throttling (SEV-2)</option>
            <option value="recover_all">Recover Baseline (Healthy)</option>
          </select>

          <button
            type="button"
            (click)="triggerChaos()"
            class="px-3 py-1.5 rounded text-xs font-bold bg-[#f59e0b] text-[#090b0e] hover:bg-[#fbbf24] cursor-pointer"
          >
            Execute Scenario
          </button>

          <a
            href="/api/v1/export/incidents.csv"
            class="px-2.5 py-1.5 rounded text-xs font-semibold border border-[#242d3a] bg-[#161c24] hover:border-[#94a3b8] text-[#f3f5f7] cursor-pointer"
          >
            Export CSV
          </a>
        </div>
      </section>

      @if (feedbackMessage()) {
        <div class="bg-[#161c24] border border-[#f59e0b] text-[#fde68a] px-3 py-2 rounded text-xs font-mono-num">
          {{ feedbackMessage() }}
        </div>
      }

      <!-- Asymmetric SRE Split: Topology + Latency Chart (7 cols) & Live Incident Queue (5 cols) -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section class="xl:col-span-7 space-y-4">
          <div class="bg-[#101419] border border-[#242d3a] rounded p-3 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h1 class="text-base font-bold text-[#f3f5f7]">
                Service Dependency Topology · Focus: {{ selectedService() }}
              </h1>
              <span class="text-xs font-mono-num text-[#94a3b8]">Click any microservice node</span>
            </div>

            <app-topology-canvas
              [nodes]="topology()?.nodes ?? []"
              [edges]="topology()?.edges ?? []"
              [selectedService]="selectedService()"
              (serviceSelected)="selectedService.set($event)"
            />

            @if (selectedNode(); as n) {
              <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono-num pt-1">
                <div class="bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5">
                  <span class="text-[#94a3b8] block text-[10px]">RPS</span>
                  <strong class="text-[#f3f5f7]">{{ n.rps.toFixed(0) }}/s</strong>
                </div>
                <div class="bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5">
                  <span class="text-[#94a3b8] block text-[10px]">P50</span>
                  <strong class="text-[#f3f5f7]">{{ n.p50_ms }}ms</strong>
                </div>
                <div class="bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5">
                  <span class="text-[#94a3b8] block text-[10px]">P99</span>
                  <strong [class]="n.status === 'CRITICAL' ? 'text-[#ef4444]' : 'text-[#f3f5f7]'">
                    {{ n.p99_ms }}ms
                  </strong>
                </div>
                <div class="bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5">
                  <span class="text-[#94a3b8] block text-[10px]">ERR %</span>
                  <strong [class]="n.error_rate_pct >= 1 ? 'text-[#ef4444]' : 'text-[#10b981]'">
                    {{ n.error_rate_pct.toFixed(2) }}%
                  </strong>
                </div>
                <div class="bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5">
                  <span class="text-[#94a3b8] block text-[10px]">SATURATION</span>
                  <strong class="text-[#f59e0b]">{{ n.saturation_pct.toFixed(0) }}%</strong>
                </div>
              </div>
            }
          </div>

          <div class="bg-[#101419] border border-[#242d3a] rounded p-3">
            <div class="flex items-center justify-between mb-1">
              <h2 class="text-sm font-bold text-[#f3f5f7]">
                12-Minute Tail Latency (p99 ms) &amp; Error Cascade
              </h2>
              <span class="text-xs font-mono-num text-[#94a3b8]">Scenario: {{ topology()?.active_chaos_scenario }}</span>
            </div>
            <app-echart-panel [option]="latencyChartOption()" [height]="215" />
          </div>
        </section>

        <!-- Active & Historical Incidents Queue -->
        <section class="xl:col-span-5 bg-[#101419] border border-[#242d3a] rounded overflow-hidden">
          <div class="px-3 py-2.5 border-b border-[#242d3a] bg-[#161c24] flex items-center justify-between">
            <h2 class="text-sm font-bold text-[#f3f5f7]">Incident Queue (PostgreSQL)</h2>
            <span class="text-xs font-mono-num text-[#94a3b8]">{{ incidents().length }} tracked</span>
          </div>

          <div class="p-3 space-y-2.5 max-h-[600px] overflow-y-auto">
            @for (inc of incidents(); track inc.id) {
              <div class="bg-[#161c24] border border-[#242d3a] rounded p-3 space-y-2">
                <div class="flex items-start justify-between gap-2">
                  <div class="text-xs font-bold text-[#f3f5f7]">#{{ inc.id }} · {{ inc.title }}</div>
                  <span
                    class="px-2 py-0.5 rounded text-[10px] font-mono-num font-bold shrink-0 border"
                    [class]="statusBadgeClass(inc.status)"
                  >
                    {{ inc.severity }} · {{ inc.status }}
                  </span>
                </div>

                <div class="text-[11px] font-mono-num text-[#94a3b8]">
                  Root: {{ inc.rootService }}
                  @if (inc.mttrSeconds !== null) {
                    · MTTR {{ inc.mttrSeconds }}s
                  }
                </div>

                @if (inc.summary) {
                  <p class="text-xs text-[#cbd5e1]">{{ inc.summary }}</p>
                }

                <div class="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    (click)="openCommander(inc.id)"
                    class="px-2.5 py-1 rounded text-[11px] font-bold bg-[#f59e0b] text-[#090b0e] hover:bg-[#fbbf24] cursor-pointer"
                  >
                    Summon AI Commander
                  </button>
                  @if (inc.status !== 'RESOLVED') {
                    <button
                      type="button"
                      (click)="resolveIncident(inc.id)"
                      class="px-2.5 py-1 rounded text-[11px] font-semibold border border-[#10b981] text-[#10b981] hover:bg-[#064e3b] cursor-pointer"
                    >
                      Resolve Incident
                    </button>
                  }
                </div>
              </div>
            }
          </div>
        </section>
      </div>
    </div>
  `,
})
export class WarRoomPageComponent implements OnInit, OnDestroy {
  readonly api = inject(OpsApiService);
  private readonly router = inject(Router);

  readonly topology = signal<TopologySnapshotResponse | null>(null);
  readonly incidents = signal<IncidentView[]>([]);
  readonly selectedService = signal<string>('postgres-primary');
  readonly sseLive = signal<boolean>(true);
  readonly feedbackMessage = signal<string | null>(null);

  selectedScenario = 'db_pool_exhaustion';
  private es: EventSource | null = null;

  readonly selectedNode = computed(() => {
    const topo = this.topology();
    if (!topo) return null;
    return topo.nodes.find((n) => n.service === this.selectedService()) ?? topo.nodes[0] ?? null;
  });

  readonly latencyChartOption = computed<echarts.EChartsOption>(() => {
    const ts = this.topology()?.timeseries ?? [];
    if (ts.length === 0) return { series: [] };
    return {
      animation: false,
      backgroundColor: '#101419',
      tooltip: { trigger: 'axis' },
      legend: {
        top: 0,
        type: 'scroll',
        pageTextStyle: { color: '#94a3b8' },
        textStyle: { color: '#94a3b8', fontSize: 11 },
      },
      grid: { left: 46, right: 44, top: 38, bottom: 24 },
      xAxis: {
        type: 'category',
        data: ts.map((t) => t.minute_label),
        axisLabel: { color: '#94a3b8', fontSize: 10 },
      },
      yAxis: [
        {
          type: 'value',
          splitLine: { lineStyle: { color: '#1e293b' } },
          axisLabel: { color: '#94a3b8', fontSize: 10, formatter: '{value}ms' },
        },
        {
          type: 'value',
          splitLine: { show: false },
          axisLabel: { color: '#ef4444', fontSize: 10, formatter: '{value}%' },
        },
      ],
      series: [
        {
          name: 'api-gateway p99',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: 2, color: '#f59e0b' },
          data: ts.map((t) => t.gateway_p99_ms),
        },
        {
          name: 'checkout-api p99',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: 2, color: '#10b981' },
          data: ts.map((t) => t.checkout_p99_ms),
        },
        {
          name: 'Error Rate %',
          type: 'line',
          yAxisIndex: 1,
          showSymbol: false,
          lineStyle: { width: 1.8, type: 'dashed', color: '#ef4444' },
          data: ts.map((t) => t.error_rate_pct),
        },
      ],
    };
  });

  ngOnInit(): void {
    void this.loadInitial();
    this.startSse();
  }

  ngOnDestroy(): void {
    this.stopSse();
  }

  private async loadInitial(): Promise<void> {
    const [topo, incs] = await Promise.all([this.api.getTopology(), this.api.listIncidents()]);
    this.topology.set(topo);
    this.incidents.set(incs);
  }

  private startSse(): void {
    this.stopSse();
    this.sseLive.set(true);
    this.es = this.api.openRadarStream((snap) => this.topology.set(snap));
  }

  private stopSse(): void {
    if (this.es) {
      this.es.close();
      this.es = null;
    }
    this.sseLive.set(false);
  }

  toggleSse(): void {
    if (this.sseLive()) this.stopSse();
    else this.startSse();
  }

  async triggerChaos(): Promise<void> {
    if (!this.api.demoToken()) {
      await this.api.ensureDemoAuth();
    }
    const res = await this.api.injectChaos(this.selectedScenario);
    this.feedbackMessage.set(
      `Executed ${res.engineResult.scenario}: ${res.engineResult.suggested_incident_title} (${res.engineResult.generated_spans} OTel spans added)`,
    );
    await this.loadInitial();
    if (res.engineResult.target_service) {
      this.selectedService.set(res.engineResult.target_service);
    }
  }

  async resolveIncident(id: number): Promise<void> {
    if (!this.api.demoToken()) {
      await this.api.ensureDemoAuth();
    }
    await this.api.updateIncidentStatus(id, 'RESOLVED', 'Resolved from SRE War-Room');
    this.feedbackMessage.set(`Incident #${id} marked RESOLVED.`);
    this.incidents.set(await this.api.listIncidents());
  }

  openCommander(id: number): void {
    void this.router.navigate(['/commander'], { queryParams: { incidentId: id } });
  }

  overallBadgeClass(st: string): string {
    if (st === 'CRITICAL') return 'bg-[#450a0a] text-[#fca5a5] border-[#ef4444]';
    if (st === 'DEGRADED') return 'bg-[#451a03] text-[#fcd34d] border-[#f59e0b]';
    return 'bg-[#064e3b] text-[#6ee7b7] border-[#10b981]';
  }

  statusBadgeClass(st: string): string {
    if (st === 'OPEN') return 'bg-[#450a0a] text-[#fca5a5] border-[#ef4444]';
    if (st === 'MITIGATED') return 'bg-[#451a03] text-[#fcd34d] border-[#f59e0b]';
    return 'bg-[#064e3b] text-[#6ee7b7] border-[#10b981]';
  }
}
