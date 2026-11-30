import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { OpsApiService } from '../core/ops-api.service';
import { AnalyzeIncidentResponse, IncidentView, TraceListResponse } from '../core/models';

@Component({
  selector: 'app-commander-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="space-y-4">
      <section class="bg-[#101419] border border-[#242d3a] rounded p-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-lg font-bold text-[#f3f5f7]">AI Incident Commander &amp; Trace Waterfall</h1>
          <p class="text-xs text-[#94a3b8]">
            Evidence-grounded RCA over statistical z-scores and OpenTelemetry parent/child trace waterfalls (OpenRouter :free / BYOK + deterministic fallback)
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <select
            [ngModel]="selectedIncidentId()"
            (ngModelChange)="selectedIncidentId.set($event)"
            aria-label="Select incident for RCA"
            class="bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5 text-xs font-semibold text-[#f3f5f7] cursor-pointer"
          >
            @for (inc of incidents(); track inc.id) {
              <option [ngValue]="inc.id">#{{ inc.id }} · {{ inc.severity }} · {{ inc.title }}</option>
            }
          </select>

          <button
            type="button"
            (click)="showByok.set(!showByok())"
            class="px-2.5 py-1.5 rounded text-xs font-semibold border border-[#242d3a] bg-[#161c24] text-[#94a3b8] hover:text-[#f3f5f7] cursor-pointer"
          >
            OpenRouter BYOK
          </button>

          <button
            type="button"
            (click)="runAnalysis()"
            class="px-3 py-1.5 rounded text-xs font-bold bg-[#f59e0b] text-[#090b0e] hover:bg-[#fbbf24] cursor-pointer"
          >
            Run AI Root-Cause Analysis
          </button>
        </div>
      </section>

      @if (showByok()) {
        <section class="bg-[#161c24] border border-[#242d3a] rounded p-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label class="space-y-1">
            <span class="font-semibold text-[#94a3b8]">Optional OpenRouter API Key (Memory-Only)</span>
            <input
              type="password"
              [ngModel]="api.byokKey()"
              (ngModelChange)="api.byokKey.set($event)"
              placeholder="sk-or-v1-..."
              class="w-full bg-[#090b0e] border border-[#242d3a] rounded px-2.5 py-1.5 font-mono-num text-[#f3f5f7]"
            />
          </label>
          <label class="space-y-1">
            <span class="font-semibold text-[#94a3b8]">Model Slug</span>
            <input
              type="text"
              [ngModel]="api.byokModel()"
              (ngModelChange)="api.byokModel.set($event)"
              class="w-full bg-[#090b0e] border border-[#242d3a] rounded px-2.5 py-1.5 font-mono-num text-[#f3f5f7]"
            />
          </label>
        </section>
      }

      @if (rca(); as r) {
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <!-- Root Cause Briefing -->
          <section class="lg:col-span-7 bg-[#101419] border border-[#242d3a] rounded p-4 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="px-2.5 py-1 rounded text-xs font-mono-num font-bold bg-[#450a0a] text-[#fca5a5] border border-[#ef4444]">
                  ROOT: {{ r.root_cause_service }}
                </span>
                <span class="px-2.5 py-1 rounded text-xs font-mono-num font-bold bg-[#064e3b] text-[#6ee7b7] border border-[#10b981]">
                  CONFIDENCE {{ r.confidence_pct }}%
                </span>
              </div>
              <span class="text-xs font-mono-num text-[#94a3b8]">{{ r.source }} · {{ r.analyze_ms }}ms</span>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 text-xs font-mono-num">
              <span class="text-[#94a3b8] mr-1">Causal Chain:</span>
              @for (hop of r.causal_chain; track hop) {
                <span class="px-2 py-0.5 rounded bg-[#161c24] border border-[#242d3a] text-[#f3f5f7]">
                  {{ hop }}
                </span>
                @if (!$last) {
                  <span class="text-[#f59e0b]">-></span>
                }
              }
            </div>

            <p class="text-sm text-[#e2e8f0] leading-relaxed bg-[#161c24] border border-[#242d3a] rounded p-3">
              {{ r.summary }}
            </p>

            <div>
              <h2 class="text-sm font-bold text-[#f3f5f7] mb-2">Recommended Mitigations</h2>
              <ul class="space-y-1.5 text-xs text-[#cbd5e1]">
                @for (m of r.recommended_mitigations; track $index) {
                  <li class="bg-[#161c24] border border-[#242d3a] rounded px-3 py-2 font-mono-num">
                    {{ m }}
                  </li>
                }
              </ul>
            </div>

            <div>
              <h2 class="text-sm font-bold text-[#f3f5f7] mb-2">Statistical Latency Z-Score Anomalies</h2>
              <div class="overflow-x-auto border border-[#242d3a] rounded">
                <table class="w-full text-left border-collapse text-xs font-mono-num">
                  <thead>
                    <tr class="bg-[#161c24] border-b border-[#242d3a] text-[#94a3b8]">
                      <th class="py-1.5 px-3">Service</th>
                      <th class="py-1.5 px-3 text-right">Baseline p99</th>
                      <th class="py-1.5 px-3 text-right">Window p99</th>
                      <th class="py-1.5 px-3 text-right">Z-Score</th>
                      <th class="py-1.5 px-3 text-right">Err %</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of r.anomalies; track a.service) {
                      <tr class="border-b border-[#161c24]">
                        <td class="py-1.5 px-3 font-semibold text-[#f3f5f7]">{{ a.service }}</td>
                        <td class="py-1.5 px-3 text-right text-[#94a3b8]">{{ a.baseline_p99_ms }}ms</td>
                        <td class="py-1.5 px-3 text-right text-[#f59e0b]">{{ a.current_p99_ms }}ms</td>
                        <td class="py-1.5 px-3 text-right font-bold" [class]="a.z_score >= 3 ? 'text-[#ef4444]' : 'text-[#10b981]'">
                          {{ a.z_score }}σ
                        </td>
                        <td class="py-1.5 px-3 text-right">{{ a.error_rate_pct }}%</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <!-- Postmortem Draft + Evidence Logs -->
          <section class="lg:col-span-5 bg-[#101419] border border-[#242d3a] rounded p-4 space-y-3">
            <h2 class="text-sm font-bold text-[#f3f5f7]">Evidence Logs &amp; Trace IDs</h2>
            <div class="space-y-1.5 text-xs font-mono-num">
              @for (line of r.evidence_log_samples; track $index) {
                <div class="bg-[#090b0e] border border-[#242d3a] rounded px-2.5 py-1.5 text-[#fca5a5]">
                  {{ line }}
                </div>
              }
            </div>

            <h2 class="text-sm font-bold text-[#f3f5f7] pt-2">Generated Postmortem Draft (Markdown)</h2>
            <pre class="bg-[#090b0e] border border-[#242d3a] rounded p-3 text-[11px] font-mono-num text-[#cbd5e1] whitespace-pre-wrap max-h-72 overflow-y-auto">{{ r.postmortem_markdown }}</pre>
          </section>
        </div>
      }

      <!-- Distributed Trace Span Waterfall -->
      @if (traceData(); as td) {
        <section class="bg-[#101419] border border-[#242d3a] rounded p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-bold text-[#f3f5f7]">
                Distributed OpenTelemetry Trace Waterfall · {{ td.selected_trace_id }}
              </h2>
              <p class="text-xs text-[#94a3b8]">Click any recent trace root to inspect span timing propagation</p>
            </div>
            <select
              [ngModel]="td.selected_trace_id"
              (ngModelChange)="selectTrace($event)"
              aria-label="Select OTel trace ID"
              class="bg-[#161c24] border border-[#242d3a] rounded px-2.5 py-1.5 text-xs font-mono-num text-[#f3f5f7] cursor-pointer"
            >
              @for (t of td.traces; track t.trace_id) {
                <option [ngValue]="t.trace_id">
                  {{ t.trace_id }} · {{ t.status }} · {{ t.duration_ms }}ms
                </option>
              }
            </select>
          </div>

          <div class="space-y-2">
            @for (sp of td.waterfall_spans; track sp.span_id) {
              <div class="grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-xs font-mono-num bg-[#161c24] border border-[#242d3a] rounded px-3 py-2">
                <div class="md:col-span-4 truncate">
                  <span
                    class="inline-block w-2 h-2 rounded-full mr-2"
                    [class]="sp.status === 'ERROR' ? 'bg-[#ef4444]' : 'bg-[#10b981]'"
                  ></span>
                  <strong class="text-[#f3f5f7]">{{ sp.service }}</strong>
                  <span class="text-[#94a3b8] ml-1.5">{{ sp.operation }}</span>
                </div>
                <div class="md:col-span-6 h-4 bg-[#090b0e] rounded relative overflow-hidden border border-[#242d3a]">
                  <div
                    class="h-full absolute top-0 rounded-xs"
                    [style.left.%]="spanLeftPct(sp.start_offset_ms)"
                    [style.width.%]="spanWidthPct(sp.duration_ms)"
                    [style.background-color]="sp.status === 'ERROR' ? '#ef4444' : '#10b981'"
                  ></div>
                </div>
                <div class="md:col-span-2 text-right font-bold" [class]="sp.status === 'ERROR' ? 'text-[#ef4444]' : 'text-[#cbd5e1]'">
                  {{ sp.duration_ms.toFixed(1) }}ms ({{ sp.status_code }})
                </div>
              </div>
            }
          </div>
        </section>
      }
    </div>
  `,
})
export class CommanderPageComponent implements OnInit {
  readonly api = inject(OpsApiService);
  private readonly route = inject(ActivatedRoute);

  readonly incidents = signal<IncidentView[]>([]);
  readonly selectedIncidentId = signal<number>(1);
  readonly rca = signal<AnalyzeIncidentResponse | null>(null);
  readonly traceData = signal<TraceListResponse | null>(null);
  readonly showByok = signal<boolean>(false);

  readonly maxWaterfallEndMs = computed(() => {
    const spans = this.traceData()?.waterfall_spans ?? [];
    if (spans.length === 0) return 100;
    return Math.max(...spans.map((s) => s.start_offset_ms + s.duration_ms), 25);
  });

  ngOnInit(): void {
    void this.init();
  }

  private async init(): Promise<void> {
    const qId = Number(this.route.snapshot.queryParamMap.get('incidentId') || 1);
    const [incs, tr] = await Promise.all([this.api.listIncidents(), this.api.getTraces()]);
    this.incidents.set(incs);
    this.traceData.set(tr);
    if (incs.some((i) => i.id === qId)) {
      this.selectedIncidentId.set(qId);
    } else if (incs.length > 0) {
      this.selectedIncidentId.set(incs[0].id);
    }
    await this.runAnalysis();
  }

  async runAnalysis(): Promise<void> {
    if (!this.api.demoToken()) {
      await this.api.ensureDemoAuth();
    }
    const res = await this.api.analyzeIncident(Number(this.selectedIncidentId()));
    this.rca.set(res);
  }

  async selectTrace(traceId: string): Promise<void> {
    this.traceData.set(await this.api.getTraces(traceId));
  }

  spanLeftPct(offset: number): number {
    return Math.min(94, Math.max(0, (offset / this.maxWaterfallEndMs()) * 100));
  }

  spanWidthPct(dur: number): number {
    return Math.max(2.5, Math.min(100, (dur / this.maxWaterfallEndMs()) * 100));
  }
}
