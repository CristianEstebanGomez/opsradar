import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { OpsApiService } from '../core/ops-api.service';
import {
  AnalyzeIncidentResponse,
  ExplainSpanResponse,
  GraphqlTimelineEvent,
  IncidentView,
  TraceListResponse,
  TraceSpanItem,
} from '../core/models';

const QUICK_PROMPTS: Array<{ label: string; question: string }> = [
  { label: 'Full Root-Cause Diagnosis', question: '' },
  { label: 'Explain Trace Bottleneck', question: 'Explain the cascading bottleneck across the trace waterfall' },
  { label: 'Mitigation & Rollback Plan', question: 'What is the priority mitigation and rollback plan?' },
  { label: 'Draft Customer Status Update', question: 'Draft a customer status page and Slack exec update' },
];

@Component({
  selector: 'app-commander-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="space-y-4">
      <!-- Guided Header Strip -->
      <section class="bg-[#ffffff] border border-[#d0d1cc] rounded p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-lg font-semibold text-[#18191b]">AI Incident Commander &amp; Trace Waterfall</h1>
          <p class="text-xs text-[#55585e]">
            1. Select an incident case &rarr; 2. Ask an SRE triage question or run Deep RCA &rarr; 3. Inspect trace spans &amp; resolve with MTTR
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <select
            [ngModel]="selectedIncidentId()"
            (ngModelChange)="onIncidentSelect($event)"
            aria-label="Select incident for RCA"
            class="bg-[#ffffff] border border-[#d0d1cc] rounded px-3 py-1.5 text-xs font-semibold text-[#18191b] cursor-pointer max-w-[340px]"
          >
            @for (inc of incidents(); track inc.id) {
              <option [ngValue]="inc.id">
                #{{ inc.id }} · {{ inc.severity }} [{{ inc.status }}] · {{ inc.title }}
              </option>
            }
          </select>

          <button
            type="button"
            (click)="showByok.set(!showByok())"
            class="px-3 py-1.5 rounded text-xs font-semibold border border-[#d0d1cc] bg-[#f8f8f6] text-[#18191b] hover:border-[#18191b] cursor-pointer"
          >
            {{ showByok() ? 'Hide OpenRouter Key' : 'OpenRouter :free / BYOK' }}
          </button>

          <button
            type="button"
            [disabled]="analyzing()"
            (click)="runAnalysis()"
            class="px-3.5 py-1.5 rounded text-xs font-semibold bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] disabled:opacity-60 cursor-pointer"
          >
            {{ analyzing() ? 'Investigating Telemetry...' : 'Run AI Root-Cause Analysis' }}
          </button>
        </div>
      </section>

      @if (showByok()) {
        <section class="bg-[#ffffff] border border-[#d0d1cc] rounded p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label class="space-y-1">
            <span class="font-semibold text-[#55585e]">Optional OpenRouter API Key (Memory-Only)</span>
            <input
              type="password"
              [ngModel]="api.byokKey()"
              (ngModelChange)="api.byokKey.set($event)"
              placeholder="sk-or-v1-... (leave blank for deterministic grounded analyzer)"
              class="w-full bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-1.5 font-mono-num text-[#18191b]"
            />
          </label>
          <label class="space-y-1">
            <span class="font-semibold text-[#55585e]">Model Slug</span>
            <input
              type="text"
              [ngModel]="api.byokModel()"
              (ngModelChange)="api.byokModel.set($event)"
              class="w-full bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-1.5 font-mono-num text-[#18191b]"
            />
          </label>
        </section>
      }

      @if (actionFeedback()) {
        <div class="bg-[#ecfdf5] border border-[#a7f3d0] text-[#157f56] px-3.5 py-2.5 rounded text-xs font-mono-num">
          {{ actionFeedback() }}
        </div>
      }

      @if (errorBanner()) {
        <div class="bg-[#fef2f2] border border-[#fecaca] text-[#c81e1e] px-3.5 py-2.5 rounded text-xs font-mono-num">
          {{ errorBanner() }}
        </div>
      }

      <!-- Asymmetric 4 / 8 Investigation Workbench -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <!-- Left Column: Case File, Remediation Controls & Live Audit Timeline -->
        <aside class="lg:col-span-4 space-y-4">
          @if (selectedIncident(); as inc) {
            <section class="bg-[#ffffff] border border-[#d0d1cc] rounded p-4 space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <span class="text-[10px] font-mono-num uppercase text-[#55585e]">Case File #{{ inc.id }}</span>
                  <h2 class="text-sm font-semibold text-[#18191b]">{{ inc.title }}</h2>
                </div>
                <span
                  class="px-2 py-0.5 rounded text-[10px] font-mono-num font-semibold border shrink-0"
                  [class]="
                    inc.status === 'OPEN'
                      ? 'bg-[#fef2f2] text-[#c81e1e] border-[#fecaca]'
                      : inc.status === 'MITIGATED'
                        ? 'bg-[#fffbeb] text-[#b45309] border-[#fde68a]'
                        : 'bg-[#ecfdf5] text-[#157f56] border-[#a7f3d0]'
                  "
                >
                  {{ inc.severity }} · {{ inc.status }}
                </span>
              </div>

              <div class="grid grid-cols-2 gap-2 text-xs font-mono-num">
                <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-2.5 py-1.5">
                  <span class="text-[10px] text-[#55585e] block">ROOT SERVICE</span>
                  <strong class="text-[#18191b]">{{ inc.rootService }}</strong>
                </div>
                <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-2.5 py-1.5">
                  <span class="text-[10px] text-[#55585e] block">MTTR RECORD</span>
                  <strong class="text-[#18191b]">{{ inc.mttrSeconds !== null ? inc.mttrSeconds + 's' : 'Active' }}</strong>
                </div>
              </div>

              @if (inc.summary) {
                <p class="text-xs text-[#3b3e45] bg-[#f8f8f6] border border-[#d0d1cc] rounded p-2.5">
                  {{ inc.summary }}
                </p>
              }

              <div class="space-y-2 pt-1">
                <div class="text-[10px] font-mono-num uppercase text-[#55585e]">Remediation Runbook Actions</div>
                <div class="flex flex-wrap gap-2">
                  @if (inc.status === 'OPEN') {
                    <button
                      type="button"
                      [disabled]="analyzing()"
                      (click)="updateStatus('MITIGATED')"
                      class="px-2.5 py-1.5 rounded text-xs font-semibold border border-[#b45309] bg-[#fffbeb] text-[#b45309] hover:bg-[#fef3c7] cursor-pointer"
                    >
                      Mark Mitigated
                    </button>
                  }
                  @if (inc.status !== 'RESOLVED') {
                    <button
                      type="button"
                      [disabled]="analyzing()"
                      (click)="applyFixAndResolve()"
                      class="px-2.5 py-1.5 rounded text-xs font-semibold bg-[#157f56] text-[#ffffff] hover:bg-[#116846] cursor-pointer"
                    >
                      Apply Auto-Fix &amp; Resolve
                    </button>
                  } @else {
                    <button
                      type="button"
                      [disabled]="analyzing()"
                      (click)="updateStatus('OPEN')"
                      class="px-2.5 py-1.5 rounded text-xs font-semibold border border-[#d0d1cc] bg-[#f8f8f6] text-[#18191b] hover:border-[#18191b] cursor-pointer"
                    >
                      Re-open Case
                    </button>
                  }
                </div>
              </div>
            </section>
          }

          <section class="bg-[#ffffff] border border-[#d0d1cc] rounded overflow-hidden">
            <div class="px-4 py-2.5 bg-[#e4e4e0] border-b border-[#d0d1cc] flex items-center justify-between">
              <h2 class="text-xs font-semibold text-[#18191b] uppercase font-mono-num">Audit Timeline (GraphQL)</h2>
              <span class="text-[11px] font-mono-num text-[#55585e]">{{ timelineEvents().length }} events</span>
            </div>
            <div class="p-3 space-y-2 max-h-[340px] overflow-y-auto text-xs">
              @if (timelineEvents().length === 0) {
                <p class="text-[#55585e]">Loading GraphQL audit timeline...</p>
              } @else {
                @for (ev of timelineEvents(); track $index) {
                  <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded p-2.5 space-y-1">
                    <div class="flex items-center justify-between gap-2 font-mono-num text-[10px]">
                      <span class="font-semibold text-[#c2501b]">{{ ev.eventType }}</span>
                      <span class="text-[#55585e]">{{ ev.actor }}</span>
                    </div>
                    <p class="text-[#18191b]">{{ ev.message }}</p>
                  </div>
                }
              }
            </div>
          </section>
        </aside>

        <!-- Right Column: Interactive AI Commander Prompt Console & Evidence -->
        <section class="lg:col-span-8 space-y-4">
          <div class="bg-[#ffffff] border border-[#d0d1cc] rounded p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold text-[#18191b]">Interactive AI Triage Console</h2>
              @if (lastAnalyzedAt()) {
                <span class="text-[11px] font-mono-num text-[#157f56]">
                  Updated {{ lastAnalyzedAt() }} · {{ rca()?.source }} ({{ rca()?.analyze_ms }}ms)
                </span>
              }
            </div>

            <!-- Question / Prompt Form -->
            <form (submit)="submitPrompt($event)" class="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                [(ngModel)]="promptInput"
                name="commanderPrompt"
                aria-label="Ask AI Incident Commander"
                placeholder="Ask AI Commander anything (e.g., 'Why is checkout-api timing out?' or 'Write Slack update')"
                class="flex-1 bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-2 text-xs text-[#18191b]"
              />
              <button
                type="submit"
                [disabled]="analyzing()"
                class="px-4 py-2 rounded text-xs font-semibold bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] disabled:opacity-60 cursor-pointer shrink-0"
              >
                {{ analyzing() ? 'Analyzing...' : 'Ask Commander' }}
              </button>
            </form>

            <!-- Quick One-Click Triage Prompts -->
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-mono-num uppercase text-[#55585e] mr-1">Quick Prompts:</span>
              @for (qp of quickPrompts; track qp.label) {
                <button
                  type="button"
                  [disabled]="analyzing()"
                  (click)="askQuickPrompt(qp.question)"
                  class="px-2.5 py-1 rounded text-xs font-medium bg-[#f8f8f6] border border-[#d0d1cc] text-[#18191b] hover:border-[#c2501b] cursor-pointer"
                >
                  {{ qp.label }}
                </button>
              }
            </div>

            <!-- Live Multi-Stage Progress Bar -->
            @if (analyzing()) {
              <div class="bg-[#fffbeb] border border-[#fde68a] rounded p-3 text-xs font-mono-num text-[#b45309]">
                Stage {{ investigationStep() }}/4: {{ investigationStepLabel() }}
              </div>
            }

            @if (rca(); as r) {
              <!-- Confidence + Root Cause + Grounded Answer -->
              <div class="space-y-3 pt-2 border-t border-[#e4e4e0]">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="px-2.5 py-1 rounded text-xs font-mono-num font-semibold bg-[#fef2f2] text-[#c81e1e] border border-[#fecaca]">
                      ROOT: {{ r.root_cause_service }}
                    </span>
                    <span class="px-2.5 py-1 rounded text-xs font-mono-num font-semibold bg-[#ecfdf5] text-[#157f56] border border-[#a7f3d0]">
                      CONFIDENCE {{ r.confidence_pct }}%
                    </span>
                  </div>

                  <button
                    type="button"
                    (click)="openSuggestedSql(r.suggested_sql)"
                    class="px-2.5 py-1 rounded text-xs font-mono-num font-medium bg-[#18191b] text-[#ffffff] hover:bg-[#33363b] cursor-pointer"
                  >
                    Run Evidence Query in DuckDB SQL &rarr;
                  </button>
                </div>

                @if (r.question) {
                  <div class="text-xs font-mono-num text-[#55585e]">
                    Prompt: <span class="text-[#18191b] font-semibold">"{{ r.question }}"</span>
                  </div>
                }

                <div class="bg-[#f8f8f6] border border-[#d0d1cc] rounded p-3.5 text-sm text-[#18191b] leading-relaxed">
                  {{ r.answer }}
                </div>

                <!-- Causal Chain & Clickable Trace Pills -->
                <div class="flex flex-wrap items-center justify-between gap-3 text-xs font-mono-num">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-[#55585e]">Causal Chain:</span>
                    @for (hop of r.causal_chain; track hop) {
                      <span class="px-2 py-0.5 rounded bg-[#e4e4e0] text-[#18191b] font-medium">{{ hop }}</span>
                      @if (!$last) {
                        <span class="text-[#c2501b] font-semibold">&rarr;</span>
                      }
                    }
                  </div>

                  @if (r.evidence_trace_ids.length > 0) {
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="text-[#55585e]">Inspect Trace:</span>
                      @for (trId of r.evidence_trace_ids; track trId) {
                        <button
                          type="button"
                          (click)="selectTrace(trId)"
                          class="px-2 py-0.5 rounded border text-[11px] cursor-pointer"
                          [class]="
                            traceData()?.selected_trace_id === trId
                              ? 'bg-[#c2501b] text-[#ffffff] border-[#c2501b]'
                              : 'bg-[#ffffff] text-[#18191b] border-[#d0d1cc] hover:border-[#c2501b]'
                          "
                        >
                          {{ trId }}
                        </button>
                      }
                    </div>
                  }
                </div>

                <!-- Mitigations + Z-Score Table -->
                <div class="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-1">
                  <div>
                    <h3 class="text-xs font-semibold uppercase font-mono-num text-[#55585e] mb-2">
                      Recommended Mitigations
                    </h3>
                    <ul class="space-y-1.5 text-xs text-[#18191b]">
                      @for (m of r.recommended_mitigations; track $index) {
                        <li class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-2 font-mono-num">
                          <span class="text-[#c2501b] font-semibold mr-1.5">0{{ $index + 1 }}.</span>{{ m }}
                        </li>
                      }
                    </ul>
                  </div>

                  <div>
                    <h3 class="text-xs font-semibold uppercase font-mono-num text-[#55585e] mb-2">
                      Baseline Z-Score Drift
                    </h3>
                    <div class="overflow-x-auto border border-[#d0d1cc] rounded">
                      <table class="w-full text-left border-collapse text-xs font-mono-num">
                        <thead>
                          <tr class="bg-[#e4e4e0] border-b border-[#d0d1cc] text-[#55585e]">
                            <th class="py-1.5 px-2.5">Service</th>
                            <th class="py-1.5 px-2.5 text-right">Base p99</th>
                            <th class="py-1.5 px-2.5 text-right">Live p99</th>
                            <th class="py-1.5 px-2.5 text-right">Z-Score</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (a of r.anomalies; track a.service) {
                            <tr class="border-b border-[#eeeeec]">
                              <td class="py-1.5 px-2.5 font-semibold text-[#18191b]">{{ a.service }}</td>
                              <td class="py-1.5 px-2.5 text-right text-[#55585e]">{{ a.baseline_p99_ms }}ms</td>
                              <td class="py-1.5 px-2.5 text-right font-semibold text-[#18191b]">{{ a.current_p99_ms }}ms</td>
                              <td
                                class="py-1.5 px-2.5 text-right font-semibold"
                                [class]="a.z_score >= 3 ? 'text-[#c81e1e]' : 'text-[#157f56]'"
                              >
                                {{ a.z_score }}σ
                              </td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                <!-- AI Config Diff Remediation Patch + Postmortem Export -->
                @if (r.config_patch; as patch) {
                  <div class="bg-[#ffffff] border border-[#d0d1cc] rounded overflow-hidden">
                    <div class="px-3.5 py-2 bg-[#e4e4e0] border-b border-[#d0d1cc] flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
                      <div>
                        <strong class="text-[#18191b]">AI Infra Config Patch: {{ patch.title }}</strong>
                        <span class="text-[#55585e] ml-2">({{ patch.target_file }})</span>
                      </div>
                      <button
                        type="button"
                        (click)="copyPatch(patch.diff)"
                        class="px-2.5 py-1 rounded bg-[#18191b] text-[#ffffff] hover:bg-[#323438] cursor-pointer"
                      >
                        {{ copiedPatch() ? 'Patch Copied!' : 'Copy Config Diff' }}
                      </button>
                    </div>
                    <div class="p-3 bg-[#18191b] text-[11px] font-mono-num overflow-x-auto space-y-0.5">
                      @for (line of diffLines(patch.diff); track $index) {
                        <div
                          [class]="
                            line.startsWith('+') && !line.startsWith('+++')
                              ? 'text-[#6ee7b7]'
                              : line.startsWith('-') && !line.startsWith('---')
                                ? 'text-[#fca5a5]'
                                : 'text-[#94a3b8]'
                          "
                        >
                          {{ line }}
                        </div>
                      }
                    </div>
                  </div>
                }

                <!-- High-Contrast Graphite Postmortem Export Block -->
                <div class="bg-[#18191b] text-[#eeeeec] rounded p-4 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-mono-num font-semibold text-[#f8f8f6]">
                      Generated Postmortem Draft (Markdown)
                    </span>
                    <button
                      type="button"
                      (click)="copyPostmortem(r.postmortem_markdown)"
                      class="px-2.5 py-1 rounded text-xs font-mono-num bg-[#2b2e33] border border-[#44484f] text-[#ffffff] hover:border-[#c2501b] cursor-pointer"
                    >
                      {{ copiedPostmortem() ? 'Copied to Clipboard!' : 'Copy Markdown' }}
                    </button>
                  </div>
                  <pre class="text-[11px] font-mono-num text-[#d0d1cc] whitespace-pre-wrap max-h-48 overflow-y-auto">{{ r.postmortem_markdown }}</pre>
                </div>
              </div>
            }
          </div>
        </section>
      </div>

      <!-- Distributed Trace Span Waterfall -->
      @if (traceData(); as td) {
        <section class="bg-[#ffffff] border border-[#d0d1cc] rounded p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold text-[#18191b]">
                Distributed OpenTelemetry Trace Waterfall · <span class="font-mono-num">{{ td.selected_trace_id }}</span>
              </h2>
              <p class="text-xs text-[#55585e]">
                Showing traces correlated with {{ selectedIncident()?.rootService ?? 'active cluster' }}. Click any span bar to inspect full tags.
              </p>
            </div>
            <select
              [ngModel]="td.selected_trace_id"
              (ngModelChange)="selectTrace($event)"
              aria-label="Select OTel trace ID"
              class="bg-[#f8f8f6] border border-[#d0d1cc] rounded px-3 py-1.5 text-xs font-mono-num text-[#18191b] cursor-pointer"
            >
              @for (t of td.traces; track t.trace_id) {
                <option [ngValue]="t.trace_id">
                  {{ t.trace_id }} · {{ t.status }} · {{ t.duration_ms }}ms
                </option>
              }
            </select>
          </div>

          <div class="space-y-1.5">
            @for (sp of td.waterfall_spans; track sp.span_id) {
              <button
                type="button"
                (click)="selectSpan(sp)"
                class="w-full text-left grid grid-cols-1 md:grid-cols-12 gap-2 items-center text-xs font-mono-num rounded px-3 py-2 border transition-colors cursor-pointer"
                [class]="
                  inspectedSpan()?.span_id === sp.span_id
                    ? 'bg-[#fffbf8] border-[#c2501b]'
                    : 'bg-[#f8f8f6] border-[#d0d1cc] hover:border-[#55585e]'
                "
              >
                <div class="md:col-span-4 truncate">
                  <span class="text-[#55585e] mr-1">{{ sp.parent_span_id ? '└─' : '●' }}</span>
                  <strong class="text-[#18191b]">{{ sp.service }}</strong>
                  <span class="text-[#55585e] ml-1.5">{{ sp.operation }}</span>
                </div>
                <div class="md:col-span-6 h-4 bg-[#e4e4e0] rounded relative overflow-hidden border border-[#d0d1cc]">
                  <div
                    class="h-full absolute top-0 rounded-xs"
                    [style.left.%]="spanLeftPct(sp.start_offset_ms)"
                    [style.width.%]="spanWidthPct(sp.duration_ms)"
                    [style.background-color]="sp.status === 'ERROR' ? '#c81e1e' : '#157f56'"
                  ></div>
                </div>
                <div
                  class="md:col-span-2 text-right font-semibold"
                  [class]="sp.status === 'ERROR' ? 'text-[#c81e1e]' : 'text-[#18191b]'"
                >
                  {{ sp.duration_ms.toFixed(1) }}ms ({{ sp.status_code }})
                </div>
              </button>
            }
          </div>

          @if (inspectedSpan(); as sel) {
            <div class="bg-[#e4e4e0] border border-[#d0d1cc] rounded p-3 space-y-2 text-xs font-mono-num">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>Span {{ sel.span_id }}</strong> · service=<span class="text-[#c2501b]">{{ sel.service }}</span> ·
                  offset={{ sel.start_offset_ms }}ms · status={{ sel.status_code }}
                  @if (sel.error_message) {
                    <span class="block text-[#c81e1e] mt-1">Error Payload: {{ sel.error_message }}</span>
                  }
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    (click)="diagnoseSpan(sel)"
                    class="px-2.5 py-1 rounded bg-[#c2501b] text-[#ffffff] hover:bg-[#a54114] cursor-pointer"
                  >
                    Explain Span with AI
                  </button>
                  <button
                    type="button"
                    (click)="openTraceSql(sel.trace_id)"
                    class="px-2.5 py-1 rounded bg-[#ffffff] border border-[#d0d1cc] hover:border-[#18191b] text-[#18191b] cursor-pointer"
                  >
                    Inspect in DuckDB SQL &rarr;
                  </button>
                </div>
              </div>
              @if (spanExplanation(); as spExp) {
                <div class="bg-[#ffffff] border border-[#d0d1cc] rounded p-2.5 font-sans text-[#18191b] space-y-1">
                  <div class="text-[11px] font-mono-num text-[#157f56] font-semibold">
                    AI Span Diagnosis · {{ spExp.share_of_trace_pct }}% of trace duration · {{ spExp.source }}
                  </div>
                  <p class="text-xs leading-relaxed">{{ spExp.explanation }}</p>
                </div>
              }
            </div>
          }
        </section>
      }
    </div>
  `,
})
export class CommanderPageComponent implements OnInit {
  readonly api = inject(OpsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly quickPrompts = QUICK_PROMPTS;
  readonly incidents = signal<IncidentView[]>([]);
  readonly selectedIncidentId = signal<number>(1);
  readonly rca = signal<AnalyzeIncidentResponse | null>(null);
  readonly traceData = signal<TraceListResponse | null>(null);
  readonly timelineEvents = signal<GraphqlTimelineEvent[]>([]);
  readonly inspectedSpan = signal<TraceSpanItem | null>(null);
  readonly spanExplanation = signal<ExplainSpanResponse | null>(null);
  readonly showByok = signal<boolean>(false);
  readonly analyzing = signal<boolean>(false);
  readonly investigationStep = signal<number>(1);
  readonly lastAnalyzedAt = signal<string | null>(null);
  readonly copiedPostmortem = signal<boolean>(false);
  readonly copiedPatch = signal<boolean>(false);
  readonly actionFeedback = signal<string | null>(null);
  readonly errorBanner = signal<string | null>(null);

  promptInput = '';

  readonly selectedIncident = computed(
    () => this.incidents().find((i) => i.id === Number(this.selectedIncidentId())) ?? null,
  );

  readonly investigationStepLabel = computed(() => {
    const s = this.investigationStep();
    if (s === 1) return 'Scanning OpenTelemetry root/child span timings...';
    if (s === 2) return 'Computing statistical p99 baseline z-score anomalies...';
    if (s === 3) return 'Correlating structured error logs from affected services...';
    return 'Synthesizing grounded SRE response & postmortem...';
  });

  readonly maxWaterfallEndMs = computed(() => {
    const spans = this.traceData()?.waterfall_spans ?? [];
    if (spans.length === 0) return 100;
    return Math.max(...spans.map((s) => s.start_offset_ms + s.duration_ms), 25);
  });

  ngOnInit(): void {
    void this.init();
  }

  private async init(): Promise<void> {
    try {
      const qId = Number(this.route.snapshot.queryParamMap.get('incidentId') || 1);
      const incs = await this.api.listIncidents();
      this.incidents.set(incs);
      if (incs.some((i) => i.id === qId)) {
        this.selectedIncidentId.set(qId);
      } else if (incs.length > 0) {
        this.selectedIncidentId.set(incs[0].id);
      }
      await this.loadCaseContext(false);
    } catch {
      this.errorBanner.set('Could not load incident workspace. Check backend health.');
    }
  }

  async onIncidentSelect(id: number): Promise<void> {
    this.selectedIncidentId.set(Number(id));
    this.promptInput = '';
    this.inspectedSpan.set(null);
    await this.loadCaseContext(true);
  }

  private async loadCaseContext(showProgress: boolean): Promise<void> {
    const inc = this.selectedIncident();
    const svc = inc?.rootService;
    try {
      const [tr, gqlData] = await Promise.all([
        this.api.getTraces(undefined, svc),
        this.api.fetchGraphqlIncidents().catch(() => ({ incidents: [], slos: [] })),
      ]);
      this.traceData.set(tr);
      const matchedGql = gqlData.incidents.find((g) => Number(g.id) === Number(this.selectedIncidentId()));
      this.timelineEvents.set(matchedGql?.timelineEvents ?? []);
    } catch {
      // Fallback timeline/trace loading handled gracefully
    }
    await this.runAnalysis(showProgress);
  }

  async submitPrompt(ev: Event): Promise<void> {
    ev.preventDefault();
    await this.runAnalysis(true);
  }

  async askQuickPrompt(question: string): Promise<void> {
    this.promptInput = question;
    await this.runAnalysis(true);
  }

  async runAnalysis(animateSteps = true): Promise<void> {
    this.analyzing.set(true);
    this.errorBanner.set(null);
    this.copiedPostmortem.set(false);
    try {
      if (animateSteps) {
        for (const step of [1, 2, 3, 4]) {
          this.investigationStep.set(step);
          await new Promise((resolve) => setTimeout(resolve, 90));
        }
      }
      const res = await this.api.analyzeIncident(Number(this.selectedIncidentId()), this.promptInput);
      this.rca.set(res);
      this.lastAnalyzedAt.set(new Date().toLocaleTimeString());
      // Refresh timeline so AI_COMMANDER_QUERY / AI_RCA_GENERATED appears immediately
      const gqlData = await this.api.fetchGraphqlIncidents().catch(() => ({ incidents: [], slos: [] }));
      const matchedGql = gqlData.incidents.find((g) => Number(g.id) === Number(this.selectedIncidentId()));
      if (matchedGql) {
        this.timelineEvents.set(matchedGql.timelineEvents);
      }
    } catch (err: unknown) {
      this.errorBanner.set(
        `AI Commander error: ${(err as { message?: string })?.message ?? 'Analysis request failed.'}`,
      );
    } finally {
      this.analyzing.set(false);
    }
  }

  async updateStatus(status: 'OPEN' | 'MITIGATED' | 'RESOLVED'): Promise<void> {
    this.analyzing.set(true);
    this.actionFeedback.set(null);
    this.errorBanner.set(null);
    try {
      const id = Number(this.selectedIncidentId());
      await this.api.updateIncidentStatus(id, status, `Status updated to ${status} from AI Commander`);
      this.incidents.set(await this.api.listIncidents());
      const gqlData = await this.api.fetchGraphqlIncidents().catch(() => ({ incidents: [], slos: [] }));
      const matchedGql = gqlData.incidents.find((g) => Number(g.id) === id);
      if (matchedGql) this.timelineEvents.set(matchedGql.timelineEvents);
      this.actionFeedback.set(`Incident #${id} updated to ${status} in PostgreSQL.`);
    } catch (err: unknown) {
      this.errorBanner.set(`Failed to update incident status: ${(err as { message?: string })?.message ?? 'Error'}`);
    } finally {
      this.analyzing.set(false);
    }
  }

  async applyFixAndResolve(): Promise<void> {
    this.analyzing.set(true);
    this.actionFeedback.set(null);
    this.errorBanner.set(null);
    try {
      const id = Number(this.selectedIncidentId());
      await this.api.injectChaos('recover_all');
      await this.api.updateIncidentStatus(id, 'RESOLVED', 'Applied AI Commander remediation & restored baseline');
      this.incidents.set(await this.api.listIncidents());
      const gqlData = await this.api.fetchGraphqlIncidents().catch(() => ({ incidents: [], slos: [] }));
      const matchedGql = gqlData.incidents.find((g) => Number(g.id) === id);
      if (matchedGql) this.timelineEvents.set(matchedGql.timelineEvents);
      this.actionFeedback.set(`Applied remediation for #${id}: cluster restored to HEALTHY and MTTR persisted.`);
    } catch (err: unknown) {
      this.errorBanner.set(`Auto-fix failed: ${(err as { message?: string })?.message ?? 'Error'}`);
    } finally {
      this.analyzing.set(false);
    }
  }

  async selectTrace(traceId: string): Promise<void> {
    this.inspectedSpan.set(null);
    this.spanExplanation.set(null);
    const inc = this.selectedIncident();
    this.traceData.set(await this.api.getTraces(traceId, inc?.rootService));
  }

  selectSpan(sp: TraceSpanItem): void {
    this.inspectedSpan.set(sp);
    this.spanExplanation.set(null);
  }

  async diagnoseSpan(sp: TraceSpanItem): Promise<void> {
    this.errorBanner.set(null);
    try {
      this.spanExplanation.set(await this.api.explainSpan(sp.trace_id, sp.span_id));
    } catch {
      this.errorBanner.set('Failed to explain span telemetry.');
    }
  }

  diffLines(diff: string): string[] {
    return diff.split('\n');
  }

  copyPatch(diff: string): void {
    void this.copyTextSafely(diff);
    this.copiedPatch.set(true);
    setTimeout(() => this.copiedPatch.set(false), 2000);
  }

  openSuggestedSql(sql: string): void {
    void this.router.navigate(['/logs'], { queryParams: { sql } });
  }

  openTraceSql(traceId: string): void {
    const sql = `SELECT span_id, service, operation, duration_ms, status_code, error_message FROM otel_spans WHERE trace_id = '${traceId}' ORDER BY start_offset_ms ASC`;
    this.openSuggestedSql(sql);
  }

  copyPostmortem(md: string): void {
    void this.copyTextSafely(md);
    this.copiedPostmortem.set(true);
    setTimeout(() => this.copiedPostmortem.set(false), 2000);
  }

  private async copyTextSafely(text: string): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      // Clipboard API blocked on insecure/headless context; use textarea fallback
    }
    if (typeof document === 'undefined') return;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      // Ignore if copy unsupported
    } finally {
      document.body.removeChild(ta);
    }
  }

  spanLeftPct(offset: number): number {
    return Math.min(94, Math.max(0, (offset / this.maxWaterfallEndMs()) * 100));
  }

  spanWidthPct(dur: number): number {
    return Math.max(2.5, Math.min(100, (dur / this.maxWaterfallEndMs()) * 100));
  }
}
