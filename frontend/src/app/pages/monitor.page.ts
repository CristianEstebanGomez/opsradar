import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, exhaustMap, of, timeout, timer } from 'rxjs';

interface ServiceStatus {
  id: string;
  name: string;
  url: string;
  history?: {
    weekChecks: number; weekSuccess: number; monthChecks: number; monthSuccess: number;
    samples: { at: string; ms: number; ok: boolean }[];
  };
  state: {
    status: 'UP' | 'CHECKING' | 'DOWN' | 'DEGRADED';
    checkedAt: string;
    changedAt: string;
    durationMs: number;
    result: string;
  } | null;
}

interface MonitorSnapshot {
  services: ServiceStatus[];
  events: { targetId: string; status: 'UP' | 'DOWN'; occurredAt: string; result: string }[];
}

@Component({
  selector: 'app-monitor-page',
  imports: [DatePipe, RouterLink],
  styleUrl: './monitor.page.css',
  template: `
    <div class="monitor">
      <header class="monitor-header">
        <div>
        <h1>Service status</h1>
        @if (overview(); as status) {
          <p class="monitor-summary">
            <strong>{{ status.up }} of {{ status.total }} operational</strong>
            @if (status.degraded) { <span>· {{ status.degraded }} degraded</span> }
            @if (status.down) { <span>· {{ status.down }} down</span> }
            @if (status.unconfirmed) { <span>· {{ status.unconfirmed }} awaiting a confirmed result</span> }
          </p>
          @if (status.latest) {
            <p>Last recorded check {{ status.latest | date: 'MMM d, HH:mm:ss' }} local</p>
          }
        } @else {
          <p>Availability of monitored endpoints</p>
        }
        </div>
        <aside>
          <strong>Incident simulation</strong>
          <p>Investigate a simulated checkout failure in a separate lab.</p>
          <a routerLink="/war-room">Explore the incident simulation</a>
        </aside>
      </header>

      @if (unavailable()) {
        <p class="notice" role="status">Checks are temporarily unavailable. Any results below are from the last successful refresh.</p>
      }

      @if (snapshot(); as data) {
        @if (data.services.length) {
          <section aria-labelledby="services-heading">
            <h2 id="services-heading">Monitored services</h2>
            <p class="guide">Response times for up to 30 recent checks, oldest first. Success rates count recorded checks only, including today (UTC).</p>
            <div class="service-list">
              @for (service of orderedServices(); track service.id) {
                <article>
                  <div class="service-row">
                  <div>
                    <h3>{{ service.name }}</h3>
                    <a [href]="service.url">{{ endpointPath(service.url) }}</a>
                  </div>
                  <span class="service-state" [attr.data-state]="displayStatus(service)">
                    {{ displayStatus(service) }}
                  </span>
                  @if (service.state; as state) {
                    <div class="check-detail">
                      <strong>{{ state.result }} · {{ state.durationMs }} ms</strong>
                      <span>Checked {{ state.checkedAt | date: 'HH:mm:ss' }} local</span>
                      @if (state.status === 'DOWN') {
                        <span>Down since {{ state.changedAt | date: 'MMM d, HH:mm' }} local</span>
                      }
                    </div>
                  } @else {
                    <span class="check-detail">Waiting for the first check</span>
                  }
                  <button type="button" [attr.aria-expanded]="selectedId() === service.id" [attr.aria-controls]="selectedId() === service.id ? 'diagnostics-' + service.id : null"
                    (click)="selectService(service.id)">
                    {{ selectedId() === service.id ? 'Close details' : 'Diagnose' }}
                  </button>
                  </div>
                  @if (service.history; as h) {
                    <div class="readings">
                      <div>
                        <small>Response time · {{ h.samples.length }} checks</small>
                        <div class="plot" role="img" [attr.aria-label]="'Recent response times, peak ' + peak(h.samples) + ' ms'">
                          @for (sample of h.samples; track sample.at) {
                            <i [class.failed]="!sample.ok" [class.slow]="sample.ok && sample.ms >= 2000"
                              [style.height.%]="100 * sample.ms / peak(h.samples)"
                              [attr.title]="(sample.at | date:'HH:mm:ss') + ' · ' + sample.ms + ' ms · ' + (sample.ok ? 'Success' : 'Failed')"></i>
                          }
                        </div>
                      </div>
                      <div><small>7 days · {{ h.weekChecks }} checks</small><b>{{ rate(h.weekSuccess, h.weekChecks) }}</b></div>
                      <div><small>30 days · {{ h.monthChecks }} checks</small><b>{{ rate(h.monthSuccess, h.monthChecks) }}</b></div>
                    </div>
                  }
                  @if (selectedId() === service.id) {
                    <section class="diagnostics" [id]="'diagnostics-' + service.id"
                      [attr.aria-label]="'Diagnose ' + service.name">
                      <p>Run this read-only request from your terminal to compare the response from your network.</p>
                      <pre aria-label="HTTP response and elapsed time"><code>{{ httpCommand(service) }}</code></pre>
                      <button type="button" (click)="copyCommand(service)">Copy command</button>
                      @if (copyStatus()) { <span role="status">{{ copyStatus() }}</span> }
                    </section>
                  }
                </article>
              }
            </div>
          </section>

          <section aria-labelledby="history-heading">
            <h2 id="history-heading">Outages and recoveries</h2>
            @if (data.events.length) {
              <ul class="history">
                @for (event of data.events; track $index) {
                  <li [class.outage]="event.status === 'DOWN'">
                    <strong>{{ serviceName(event.targetId) }} {{ event.status === 'DOWN' ? 'went down' : 'recovered' }}</strong>
                    <span>{{ event.result }} · {{ event.occurredAt | date: 'MMM d, HH:mm:ss' }} local</span>
                  </li>
                }
              </ul>
            } @else {
              <p class="notice">No confirmed outages recorded yet. An incident opens after two failed checks.</p>
            }
          </section>
        } @else {
          <p class="notice">This instance has no monitored services configured.</p>
        }
      } @else if (!unavailable()) {
        <p class="notice" role="status">Loading service checks…</p>
      }
    </div>
  `,
})
export class MonitorPageComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  readonly snapshot = signal<MonitorSnapshot | null>(null);
  readonly unavailable = signal(false);
  readonly selectedId = signal<string | null>(null);
  readonly copyStatus = signal('');
  readonly orderedServices = computed(() => {
    const services = this.snapshot()?.services ?? [];
    return [...services].sort((a, b) => Number(b.state?.status === 'DOWN') - Number(a.state?.status === 'DOWN'));
  });
  readonly overview = computed(() => {
    const services = this.snapshot()?.services;
    if (!services?.length) return null;
    const statuses = services.map(service => this.displayStatus(service));
    const up = statuses.filter(status => status === 'Operational').length;
    const down = statuses.filter(status => status === 'Down').length;
    const degraded = statuses.filter(status => status === 'Degraded').length;
    const latest = Math.max(...services.map(service => Date.parse(service.state?.checkedAt ?? '') || 0));
    return { up, down, degraded, total: services.length, latest,
      unconfirmed: services.length - up - down - degraded };
  });

  constructor() {
    timer(0, 10_000).pipe(
      exhaustMap(() => this.http.get<MonitorSnapshot>('/api/v1/topology?view=availability').pipe(
        timeout(8000),
        catchError(() => of(null)),
      )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(snapshot => {
      this.unavailable.set(snapshot === null);
      if (snapshot) this.snapshot.set(snapshot);
    });
  }

  peak(samples: {ms: number}[]): number {
    return Math.max(1, ...samples.map(sample => sample.ms));
  }

  rate(successes: number, checks: number): string {
    if (!checks) return 'Pending';
    if (successes === checks) return '100%';
    return Math.min(99.99, successes * 100 / checks).toFixed(2) + '%';
  }

  selectService(id: string): void {
    this.selectedId.update(active => active === id ? null : id);
    this.copyStatus.set('');
  }

  displayStatus(service: ServiceStatus): string {
    if (!service.state) return 'Pending';
    if (Date.now() - Date.parse(service.state.checkedAt) > 90_000) return 'Stale';
    switch (service.state.status) {
      case 'UP': return 'Operational';
      case 'DOWN': return 'Down';
      case 'DEGRADED': return 'Degraded';
      case 'CHECKING': return 'Checking again';
    }
  }

  endpointPath(url: string): string {
    return new URL(url).pathname;
  }

  serviceName(id: string): string {
    return this.snapshot()?.services.find(service => service.id === id)?.name ?? id;
  }

  httpCommand(service: ServiceStatus): string {
    const destination = service.url.replace(/'/g, "'\\''");
    return "curl -sS --max-time 5 -o /dev/null -w 'HTTP %{http_code} in %{time_total}s\\n' -- '" + destination + "'";
  }

  async copyCommand(service: ServiceStatus): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.httpCommand(service));
      this.copyStatus.set('Command copied');
    } catch {
      this.copyStatus.set('Clipboard unavailable. Select and copy the command above.');
    }
  }
}
