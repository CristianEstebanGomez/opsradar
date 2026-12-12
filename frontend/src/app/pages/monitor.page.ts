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
  state: {
    status: 'UP' | 'CHECKING' | 'DOWN';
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
        <h1>Service status</h1>
        <p>OpsRadar checks configured service endpoints and records when they fail and recover.</p>
        <a routerLink="/war-room">Explore the incident simulation</a>
      </header>

      @if (unavailable()) {
        <p class="notice" role="status">Checks are temporarily unavailable. Any results below are from the last successful refresh.</p>
      }

      @if (snapshot(); as data) {
        @if (data.services.length) {
          <section aria-labelledby="services-heading">
            <h2 id="services-heading">Monitored services</h2>
            <div class="service-list">
              @for (service of orderedServices(); track service.id) {
                <article class="service-row">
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
                  <button type="button" [attr.aria-expanded]="selectedId() === service.id" aria-controls="service-diagnostics"
                    (click)="selectService(service.id)">
                    {{ selectedId() === service.id ? 'Close details' : 'Diagnose' }}
                  </button>
                </article>
              }
            </div>
          </section>

          @if (selectedService(); as service) {
            <section class="diagnostics" id="service-diagnostics" aria-labelledby="diagnostic-title">
              <h2 id="diagnostic-title">Diagnose {{ service.name }}</h2>
              <p>Run this read-only request from your terminal to compare the response from your network.</p>
              <label for="diagnostic-command">HTTP response and elapsed time</label>
              <textarea readonly id="diagnostic-command" rows="2" [value]="httpCommand(service)"></textarea>
              <button type="button" (click)="copyCommand(service)">Copy command</button>
              @if (copyStatus()) { <span role="status">{{ copyStatus() }}</span> }
              <p>If only OpsRadar reports a failure, compare its check time and result with your terminal output.</p>
            </section>
          }

          <section aria-labelledby="history-heading">
            <h2 id="history-heading">Outages and recoveries</h2>
            @if (data.events.length) {
              <ul class="history">
                @for (event of data.events; track $index) {
                  <li>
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
  readonly selectedService = computed(() => this.snapshot()?.services.find(service => service.id === this.selectedId()));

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
