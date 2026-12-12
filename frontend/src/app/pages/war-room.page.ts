import { HttpErrorResponse } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import * as echarts from 'echarts';
import { OpsApiService } from '../core/ops-api.service';
import { IncidentView, TopologySnapshotResponse } from '../core/models';
import { EchartPanelComponent } from '../shared/echart-panel.component';
import { TopologyCanvasComponent } from '../shared/topology-canvas.component';

interface ChaosOption {
  id: string;
  label: string;
}

@Component({
  selector: 'app-war-room-page',
  standalone: true,
  imports: [CommonModule, FormsModule, TopologyCanvasComponent, EchartPanelComponent],
  styleUrl: './war-room.page.css',
  template: `
    <div class="space-y-4">
      <header class="incident-brief">
        <div>
          <h1>Incident room</h1>
          <p class="incident-purpose">Find where an outage starts and which services it affects.</p>
          <p>Explore a simulated checkout system whose telemetry updates live.</p>
          <button class="incident-start" type="button" (click)="focusServiceMap(serviceMap)">Explore the service map</button>
        </div>
        <dl>
          <div><dt>Open incidents</dt><dd>{{ topology() ? openIncidents().length : '—' }}</dd></div>
          <div><dt>Services monitored</dt><dd>{{ topology()?.nodes?.length ?? '—' }}</dd></div>
        </dl>
      </header>
      <!-- Architectural Control & Chaos Deck -->
      <section aria-label="Incident controls" [attr.aria-busy]="busy()" class="bg-[#ffffff] border border-[#d0d1cc] border-l-4 border-l-[#c2501b] p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-3">
            <span
              class="px-2.5 py-1 rounded text-xs font-mono-num font-semibold border"
              [class]="overallBadgeClass(topology()?.overall_status ?? 'HEALTHY')"
            >
              MESH: {{ topology()?.overall_status ?? 'CONNECTING' }}
            </span>
            <span class="text-xs font-mono-num text-[#55585e]">
              {{ topology()?.compute_ms ?? 0 }}ms · SSE {{ sseLive() ? api.sseConnectionState() : 'PAUSED' }} ·
              Active Scenario: <strong class="text-[#18191b]">{{ topology()?.active_chaos_scenario ?? 'healthy' }}</strong>
            </span>
            <button
              type="button"
              (click)="toggleSse()"
              class="px-2.5 py-1 rounded text-xs font-semibold border border-[#d0d1cc] bg-[#eeeeec] hover:border-[#18191b] text-[#18191b] cursor-pointer"
            >
              {{ sseLive() ? 'Pause Stream' : 'Resume Stream' }}
            </button>
          </div>

          @if (api.demoToken()) {
          <div class="flex flex-wrap items-center gap-2">
            <select
              [(ngModel)]="selectedScenario"
              aria-label="Chaos fault scenario"
              class="bg-[#ffffff] border border-[#d0d1cc] rounded px-3 py-1.5 text-xs font-semibold text-[#18191b] cursor-pointer"
            >
              <option value="db_pool_exhaustion">Chaos: DB Pool Exhaustion (SEV-1)</option>
              <option value="redis_latency_spike">Chaos: Redis Eviction Spike (SEV-2)</option>
              <option value="payment_gateway_502">Chaos: Payment Gateway 502 (SEV-1)</option>
              <option value="cpu_throttling">Chaos: Checkout CPU Throttling (SEV-2)</option>
              <option value="recover_all">Restore Healthy Baseline</option>
            </select>

            <button
              type="button"
              [disabled]="busy()"
              (click)="triggerChaos()"
              class="px-3.5 py-1.5 rounded text-xs font-semibold bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] disabled:opacity-60 cursor-pointer"
            >
              {{ busy() ? 'Applying...' : 'Execute Scenario' }}
            </button>

            @if ((topology()?.overall_status ?? 'HEALTHY') !== 'HEALTHY') {
              <button
                type="button"
                [disabled]="busy()"
                (click)="quickRecover()"
                class="px-3 py-1.5 rounded text-xs font-semibold border border-[#157f56] bg-[#ecfdf5] text-[#157f56] hover:bg-[#d1fae5] cursor-pointer"
              >
                Restore Baseline
              </button>
            }

            <a
              href="/api/v1/export/incidents.csv"
              class="px-2.5 py-1.5 rounded text-xs font-semibold border border-[#d0d1cc] bg-[#ffffff] hover:border-[#18191b] text-[#18191b] cursor-pointer"
            >
              Export CSV
            </a>
          </div>
          }

        </div>

        @if (api.demoToken()) {
        <!-- Tactile Quick Fault Pills -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e4e4e0]">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] font-mono-num uppercase text-[#55585e] mr-1">Simulate:</span>
            @for (opt of scenarioOptions; track opt.id) {
              <button
                type="button"
                (click)="selectAndRun(opt.id)"
                class="px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer"
                [class]="
                  (topology()?.active_chaos_scenario ?? 'healthy') === (opt.id === 'recover_all' ? 'healthy' : opt.id)
                    ? 'bg-[#18191b] text-[#ffffff] border-[#18191b]'
                    : 'bg-[#f8f8f6] text-[#18191b] border-[#d0d1cc] hover:border-[#c2501b]'
                "
              >
                {{ opt.label }}
              </button>
            }
          </div>

          @if (openIncidents().length > 0) {
            <button
              type="button"
              (click)="openCommander(openIncidents()[0].id)"
              class="px-3 py-1 rounded text-xs font-semibold bg-[#18191b] text-[#ffffff] hover:bg-[#323438] cursor-pointer"
            >
              Triage Active #{{ openIncidents()[0].id }} in AI Commander &rarr;
            </button>
          }
        </div>
        } @else {
          <p class="text-sm text-[#55585e]">
            You can explore the map and incident history without signing in.
            A reviewer session lets you simulate an outage, inspect traces and ask AI for help.
          </p>
        }
      </section>

      @if (reviewAccessRequired()) {
        <p role="status" class="rounded-lg border border-current p-3 text-sm">
          This interface is public. Live data and interactive features require reviewer access.
          <a class="font-semibold underline" href="/_preview/login">Sign in as reviewer</a>
        </p>
      } @else if (feedbackMessage()) {
        <div
          class="px-3.5 py-2.5 rounded text-xs font-mono-num border"
          [class]="
            feedbackIsError()
              ? 'bg-[#fef2f2] border-[#fecaca] text-[#c81e1e]'
              : 'bg-[#ecfdf5] border-[#a7f3d0] text-[#157f56]'
          "
        >
          {{ feedbackMessage() }}
        </div>
      } @else if (topology()?.overall_status === 'HEALTHY') {
        <div class="bg-[#ffffff] border border-[#d0d1cc] px-4 py-2.5 rounded flex flex-wrap items-center justify-between gap-2 text-xs">
          <span class="text-[#18191b]">
            <strong class="text-[#157f56]">Healthy baseline.</strong> The simulated system is operating within its normal latency range.
          </span>
          <span class="font-mono-num text-[#55585e]">{{ openIncidents().length }} Open · {{ resolvedIncidents().length }} Archive</span>
        </div>
      }

      <!-- Asymmetric 7/5 Engineering Grid -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section class="xl:col-span-7 space-y-4">
          <div #serviceMap tabindex="-1" class="service-map bg-[#ffffff] border border-[#d0d1cc] rounded p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-base font-semibold text-[#18191b]">
                  Service Dependency Topology
                </h2>
                <p class="text-xs text-[#55585e]">Follow a checkout request from the API to payments and the database.</p>
              </div>
              @if (topology(); as snapshot) {
                <label class="service-picker">
                  <span>Inspect a service</span>
                  <select [ngModel]="selectedService()" (ngModelChange)="selectedService.set($event)">
                    @for (node of snapshot.nodes; track node.service) {
                      <option [value]="node.service">{{ node.service }}</option>
                    }
                  </select>
                </label>
              }
            </div>

            <app-topology-canvas
              [nodes]="topology()?.nodes ?? []"
              [edges]="topology()?.edges ?? []"
              [selectedService]="selectedService()"
              (serviceSelected)="selectedService.set($event)"
            />

            @if (selectedNode(); as n) {
              <p class="text-sm text-[#455660]">
                <strong class="text-[#18191b]">{{ n.service }}</strong> · {{ n.status }}.
                P99 is the time within which 99% of requests finish.
              </p>
              <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono-num pt-1">
                <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-2">
                  <span class="text-[#55585e] block text-[10px]">THROUGHPUT</span>
                  <strong class="text-[#18191b]">{{ n.rps.toFixed(0) }} rps</strong>
                </div>
                <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-2">
                  <span class="text-[#55585e] block text-[10px]">P50 MEDIAN</span>
                  <strong class="text-[#18191b]">{{ n.p50_ms }}ms</strong>
                </div>
                <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-2">
                  <span class="text-[#55585e] block text-[10px]">P99 TAIL</span>
                  <strong [class]="n.status === 'CRITICAL' ? 'text-[#c81e1e]' : 'text-[#18191b]'">
                    {{ n.p99_ms }}ms
                  </strong>
                </div>
                <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-2">
                  <span class="text-[#55585e] block text-[10px]">ERROR RATE</span>
                  <strong [class]="n.error_rate_pct >= 1 ? 'text-[#c81e1e]' : 'text-[#157f56]'">
                    {{ n.error_rate_pct.toFixed(2) }}%
                  </strong>
                </div>
                <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-2">
                  <span class="text-[#55585e] block text-[10px]">SATURATION</span>
                  <strong class="text-[#b45309]">{{ n.saturation_pct.toFixed(0) }}%</strong>
                </div>
              </div>
            }
          </div>

          <div class="bg-[#ffffff] border border-[#d0d1cc] rounded p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 class="text-sm font-semibold text-[#18191b]">
                12-Minute Tail Latency (p99 ms) &amp; Error Cascade
              </h2>
              <span class="text-xs font-mono-num text-[#55585e]">Window: {{ topology()?.active_chaos_scenario }}</span>
            </div>
            <app-echart-panel [option]="latencyChartOption()" [height]="225" />
          </div>
        </section>

        <!-- Incident Ledger (PostgreSQL) -->
        <section class="xl:col-span-5 bg-[#ffffff] border border-[#d0d1cc] rounded overflow-hidden">
          <div class="px-4 py-3 border-b border-[#d0d1cc] bg-[#e4e4e0] flex items-center justify-between">
            <h2 class="text-sm font-semibold text-[#18191b]">Incident history</h2>
            <span class="text-xs font-mono-num text-[#55585e]">{{ incidents().length }} tracked</span>
          </div>

          <div class="p-3.5 space-y-3 max-h-[660px] overflow-y-auto">
            @if (openIncidents().length === 0) {
              <div class="bg-[#ecfdf5] border border-[#a7f3d0] rounded p-3 text-xs text-[#157f56]">
                <strong>No open incidents.</strong> The history below shows any recorded incidents.
              </div>
            }

            @for (inc of incidents(); track inc.id) {
              <div
                role="group"
                [attr.aria-label]="'Incident ' + inc.id"
                class="rounded p-3.5 space-y-2 border transition-colors"
                [class]="inc.status === 'OPEN' ? 'bg-[#fffbfb] border-[#fca5a5]' : 'bg-[#f8f8f6] border-[#d0d1cc]'"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="text-xs font-semibold text-[#18191b]">#{{ inc.id }} · {{ inc.title }}</div>
                  <span
                    class="px-2 py-0.5 rounded text-[10px] font-mono-num font-semibold shrink-0 border"
                    [class]="statusBadgeClass(inc.status)"
                  >
                    {{ inc.severity }} · {{ inc.status }}
                  </span>
                </div>

                <div class="text-[11px] font-mono-num text-[#55585e]">
                  Root: <span class="text-[#18191b] font-medium">{{ inc.rootService }}</span>
                  @if (inc.mttrSeconds !== null) {
                    · MTTR {{ inc.mttrSeconds }}s
                  }
                </div>

                @if (inc.summary) {
                  <p class="text-xs text-[#3b3e45]">{{ inc.summary }}</p>
                }

                @if (api.demoToken()) {
                <div class="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    (click)="openCommander(inc.id)"
                    class="px-3 py-1.5 rounded text-xs font-semibold bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] cursor-pointer"
                  >
                    Summon AI Commander
                  </button>
                  @if (inc.status !== 'RESOLVED') {
                    <button
                      type="button"
                      [disabled]="busy()"
                      (click)="resolveIncident(inc.id)"
                      class="px-2.5 py-1.5 rounded text-xs font-semibold border border-[#157f56] bg-[#ffffff] text-[#157f56] hover:bg-[#ecfdf5] cursor-pointer"
                    >
                      Resolve Incident
                    </button>
                  }
                </div>
                }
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

  readonly scenarioOptions: ChaosOption[] = [
    { id: 'recover_all', label: 'Healthy Baseline' },
    { id: 'db_pool_exhaustion', label: 'DB Pool Saturation' },
    { id: 'redis_latency_spike', label: 'Redis Stall' },
    { id: 'payment_gateway_502', label: 'Payment 502' },
    { id: 'cpu_throttling', label: 'CPU Throttling' },
  ];

  readonly topology = signal<TopologySnapshotResponse | null>(null);
  readonly incidents = signal<IncidentView[]>([]);
  readonly selectedService = signal<string>('postgres-primary');
  readonly sseLive = signal<boolean>(true);
  readonly busy = signal<boolean>(false);
  readonly feedbackMessage = signal<string | null>(null);
  readonly feedbackIsError = signal<boolean>(false);

  selectedScenario = 'db_pool_exhaustion';
  private es: EventSource | null = null;

  readonly openIncidents = computed(() => this.incidents().filter((i) => i.status !== 'RESOLVED'));
  readonly resolvedIncidents = computed(() => this.incidents().filter((i) => i.status === 'RESOLVED'));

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
      backgroundColor: '#ffffff',
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#18191b',
        borderColor: '#18191b',
        textStyle: { color: '#f8f8f6', fontSize: 11 },
      },
      legend: {
        top: 0,
        type: 'scroll',
        textStyle: { color: '#55585e', fontSize: 11 },
      },
      grid: { left: 48, right: 46, top: 36, bottom: 24 },
      xAxis: {
        type: 'category',
        data: ts.map((t) => t.minute_label),
        axisLine: { lineStyle: { color: '#d0d1cc' } },
        axisLabel: { color: '#55585e', fontSize: 10 },
      },
      yAxis: [
        {
          type: 'value',
          splitLine: { lineStyle: { color: '#eeeeec' } },
          axisLabel: { color: '#55585e', fontSize: 10, formatter: '{value}ms' },
        },
        {
          type: 'value',
          splitLine: { show: false },
          axisLabel: { color: '#c81e1e', fontSize: 10, formatter: '{value}%' },
        },
      ],
      series: [
        {
          name: 'api-gateway p99',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: 2.2, color: '#c2501b' },
          itemStyle: { color: '#c2501b' },
          data: ts.map((t) => t.gateway_p99_ms),
        },
        {
          name: 'checkout-api p99',
          type: 'line',
          showSymbol: false,
          lineStyle: { width: 2.2, color: '#157f56' },
          itemStyle: { color: '#157f56' },
          data: ts.map((t) => t.checkout_p99_ms),
        },
        {
          name: 'Error Rate %',
          type: 'line',
          yAxisIndex: 1,
          showSymbol: false,
          lineStyle: { width: 1.8, type: 'dashed', color: '#c81e1e' },
          itemStyle: { color: '#c81e1e' },
          data: ts.map((t) => t.error_rate_pct),
        },
      ],
    };
  });

  ngOnInit(): void {
    void this.loadInitial();
    this.startSse();
  }

  focusServiceMap(map: HTMLElement): void {
    map.focus({ preventScroll: true });
    map.scrollIntoView({ block: 'start' });
  }

  ngOnDestroy(): void {
    this.stopSse();
  }

  readonly reviewAccessRequired = signal(false);

  private async loadInitial(): Promise<void> {
    try {
      const [topo, incs] = await Promise.all([this.api.getTopology(), this.api.listIncidents()]);
      this.topology.set(topo);
      this.incidents.set(incs);
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 401 &&
          err.error?.error === 'review_access_required') {
        this.reviewAccessRequired.set(true);
        this.stopSse();
        return;
      }
      this.feedbackIsError.set(true);
      this.feedbackMessage.set('Unable to fetch initial telemetry snapshot. Retrying via SSE stream...');
    }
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
    this.api.sseConnectionState.set('PAUSED');
  }

  toggleSse(): void {
    if (this.sseLive()) this.stopSse();
    else this.startSse();
  }

  async selectAndRun(scenarioId: string): Promise<void> {
    this.selectedScenario = scenarioId;
    await this.triggerChaos();
  }

  async quickRecover(): Promise<void> {
    this.selectedScenario = 'recover_all';
    await this.triggerChaos();
  }

  async triggerChaos(): Promise<void> {
    const scenario = this.selectedScenario;
    this.busy.set(true);
    this.feedbackIsError.set(false);
    try {
      const res = await this.api.injectChaos(scenario);
      if (res.openedIncident) {
        const incident = res.openedIncident;
        this.incidents.update((incidents) => [incident, ...incidents.filter((item) => item.id !== incident.id)]);
      }
      this.feedbackMessage.set(
        scenario === 'recover_all'
          ? 'Restored nominal healthy cluster baseline and closed active chaos incidents.'
          : `Executed ${res.engineResult.scenario}: ${res.engineResult.suggested_incident_title} (${res.engineResult.generated_spans} OTel spans indexed).`,
      );
      await this.loadInitial();
      if (res.engineResult.target_service) {
        this.selectedService.set(res.engineResult.target_service);
      }
    } catch (err: unknown) {
      this.feedbackIsError.set(true);
      this.feedbackMessage.set(
        `Failed to apply scenario: ${(err as { message?: string })?.message ?? 'Check backend connectivity.'}`,
      );
    } finally {
      this.busy.set(false);
    }
  }

  async resolveIncident(id: number): Promise<void> {
    this.busy.set(true);
    this.feedbackIsError.set(false);
    try {
      await this.api.updateIncidentStatus(id, 'RESOLVED', 'Resolved from SRE Mesh Control Deck');
      this.feedbackMessage.set(`Incident #${id} marked RESOLVED and MTTR recorded in PostgreSQL.`);
      this.incidents.set(await this.api.listIncidents());
    } catch (err: unknown) {
      this.feedbackIsError.set(true);
      this.feedbackMessage.set(`Could not update incident #${id}: ${(err as { message?: string })?.message ?? 'Error'}`);
    } finally {
      this.busy.set(false);
    }
  }

  openCommander(id: number): void {
    void this.router.navigate(['/commander'], { queryParams: { incidentId: id } });
  }

  overallBadgeClass(st: string): string {
    if (st === 'CRITICAL') return 'bg-[#fef2f2] text-[#c81e1e] border-[#fecaca]';
    if (st === 'DEGRADED') return 'bg-[#fffbeb] text-[#b45309] border-[#fde68a]';
    return 'bg-[#ecfdf5] text-[#157f56] border-[#a7f3d0]';
  }

  statusBadgeClass(st: string): string {
    if (st === 'OPEN') return 'bg-[#fef2f2] text-[#c81e1e] border-[#fecaca]';
    if (st === 'MITIGATED') return 'bg-[#fffbeb] text-[#b45309] border-[#fde68a]';
    return 'bg-[#ecfdf5] text-[#157f56] border-[#a7f3d0]';
  }
}
