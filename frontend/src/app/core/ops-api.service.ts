import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Apollo, gql } from 'apollo-angular';
import { firstValueFrom } from 'rxjs';
import {
  AnalyzeIncidentResponse,
  ChaosActionResponse,
  DemoTokenResponse,
  IncidentView,
  OtlpSpanIngestResponse,
  SloDefinitionView,
  SqlLogQueryResponse,
  TopologySnapshotResponse,
  TraceListResponse,
} from './models';

const INCIDENTS_GQL = gql`
  query IncidentsWithTimeline {
    incidents {
      id
      title
      severity
      status
      rootService
      timelineEvents {
        actor
        eventType
        message
      }
    }
    slos {
      serviceName
      availabilityTargetPct
    }
  }
`;

@Injectable({ providedIn: 'root' })
export class OpsApiService {
  private readonly http = inject(HttpClient);
  private readonly apollo = inject(Apollo);

  readonly demoToken = signal<string | null>(null);
  readonly demoUsername = signal<string | null>(null);
  readonly byokKey = signal<string>('');
  readonly byokModel = signal<string>('openrouter/free');

  private authHeaders(): HttpHeaders {
    const tok = this.demoToken();
    let h = tok ? new HttpHeaders({ Authorization: `Bearer ${tok}` }) : new HttpHeaders();
    const key = this.byokKey().trim();
    if (key) {
      h = h.set('X-OpenRouter-Key', key);
    }
    return h;
  }

  async ensureDemoAuth(): Promise<DemoTokenResponse> {
    const res = await firstValueFrom(this.http.post<DemoTokenResponse>('/api/v1/auth/demo-token', {}));
    this.demoToken.set(res.token);
    this.demoUsername.set(res.username);
    return res;
  }

  async getTopology(): Promise<TopologySnapshotResponse> {
    return firstValueFrom(this.http.get<TopologySnapshotResponse>('/api/v1/topology'));
  }

  async listIncidents(status?: string): Promise<IncidentView[]> {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return firstValueFrom(this.http.get<IncidentView[]>(`/api/v1/incidents${qs}`));
  }

  async injectChaos(scenario: string): Promise<ChaosActionResponse> {
    return firstValueFrom(
      this.http.post<ChaosActionResponse>('/api/v1/chaos/inject', { scenario }, { headers: this.authHeaders() }),
    );
  }

  async analyzeIncident(id: number): Promise<AnalyzeIncidentResponse> {
    return firstValueFrom(
      this.http.post<AnalyzeIncidentResponse>(
        `/api/v1/incidents/${id}/analyze`,
        { byokModel: this.byokModel() },
        { headers: this.authHeaders() },
      ),
    );
  }

  async updateIncidentStatus(id: number, status: 'OPEN' | 'MITIGATED' | 'RESOLVED', note: string): Promise<IncidentView> {
    return firstValueFrom(
      this.http.patch<IncidentView>(
        `/api/v1/incidents/${id}/status`,
        { status, note },
        { headers: this.authHeaders() },
      ),
    );
  }

  async getTraces(traceId?: string, service?: string): Promise<TraceListResponse> {
    const params = new URLSearchParams();
    if (traceId) params.set('traceId', traceId);
    if (service) params.set('service', service);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return firstValueFrom(this.http.get<TraceListResponse>(`/api/v1/traces${qs}`));
  }

  async queryLogsSql(sql: string): Promise<SqlLogQueryResponse> {
    return firstValueFrom(this.http.post<SqlLogQueryResponse>('/api/v1/logs/sql', { sql }));
  }

  async listSlos(): Promise<SloDefinitionView[]> {
    return firstValueFrom(this.http.get<SloDefinitionView[]>('/api/v1/slos'));
  }

  async ingestSpan(payload: {
    service: string;
    operation: string;
    durationMs: number;
    statusCode: number;
    errorMessage?: string;
  }): Promise<OtlpSpanIngestResponse> {
    return firstValueFrom(this.http.post<OtlpSpanIngestResponse>('/api/v1/ingest/span', payload));
  }

  async fetchGraphqlIncidents(): Promise<unknown> {
    return firstValueFrom(this.apollo.query({ query: INCIDENTS_GQL, fetchPolicy: 'network-only' }));
  }

  openRadarStream(onTick: (snap: TopologySnapshotResponse) => void): EventSource {
    const es = new EventSource('/api/v1/stream/radar');
    es.addEventListener('radar-tick', (ev: MessageEvent<string>) => {
      try {
        onTick(JSON.parse(ev.data) as TopologySnapshotResponse);
      } catch {
        // Ignore transient SSE JSON fragment
      }
    });
    return es;
  }
}
