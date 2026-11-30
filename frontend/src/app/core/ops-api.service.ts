import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Apollo, gql } from 'apollo-angular';
import { firstValueFrom } from 'rxjs';
import {
  AnalyzeIncidentResponse,
  ChaosActionResponse,
  DemoTokenResponse,
  ExplainLogsResponse,
  ExplainSpanResponse,
  GraphqlIncidentItem,
  IncidentView,
  OtlpSpanIngestResponse,
  SloDefinitionView,
  SqlLogQueryResponse,
  SqlVerifyResponse,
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
  readonly liveMeshStatus = signal<'HEALTHY' | 'DEGRADED' | 'CRITICAL'>('HEALTHY');
  readonly sseConnectionState = signal<'LIVE' | 'RECONNECTING' | 'PAUSED'>('LIVE');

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
    const existing = this.demoToken();
    if (existing && this.demoUsername()) {
      return {
        token: existing,
        username: this.demoUsername() ?? 'sre-commander',
        role: 'COMMANDER',
        expiresInSeconds: 14400,
      };
    }
    const res = await firstValueFrom(this.http.post<DemoTokenResponse>('/api/v1/auth/demo-token', {}));
    this.demoToken.set(res.token);
    this.demoUsername.set(res.username);
    return res;
  }

  async refreshDemoAuth(): Promise<DemoTokenResponse> {
    this.demoToken.set(null);
    return this.ensureDemoAuth();
  }

  async getTopology(): Promise<TopologySnapshotResponse> {
    const snap = await firstValueFrom(this.http.get<TopologySnapshotResponse>('/api/v1/topology'));
    this.liveMeshStatus.set(snap.overall_status);
    return snap;
  }

  async listIncidents(status?: string): Promise<IncidentView[]> {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return firstValueFrom(this.http.get<IncidentView[]>(`/api/v1/incidents${qs}`));
  }

  async injectChaos(scenario: string): Promise<ChaosActionResponse> {
    if (!this.demoToken()) await this.ensureDemoAuth();
    return firstValueFrom(
      this.http.post<ChaosActionResponse>('/api/v1/chaos/inject', { scenario }, { headers: this.authHeaders() }),
    );
  }

  async analyzeIncident(id: number, question?: string): Promise<AnalyzeIncidentResponse> {
    if (!this.demoToken()) await this.ensureDemoAuth();
    return firstValueFrom(
      this.http.post<AnalyzeIncidentResponse>(
        `/api/v1/incidents/${id}/analyze`,
        {
          byokModel: this.byokModel(),
          ...(question?.trim() ? { question: question.trim() } : {}),
        },
        { headers: this.authHeaders() },
      ),
    );
  }

  async updateIncidentStatus(
    id: number,
    status: 'OPEN' | 'MITIGATED' | 'RESOLVED',
    note: string,
  ): Promise<IncidentView> {
    if (!this.demoToken()) await this.ensureDemoAuth();
    return firstValueFrom(
      this.http.patch<IncidentView>(
        `/api/v1/incidents/${id}/status`,
        { status, note },
        { headers: this.authHeaders() },
      ),
    );
  }

  async addTimelineNote(id: number, message: string): Promise<unknown> {
    if (!this.demoToken()) await this.ensureDemoAuth();
    return firstValueFrom(
      this.http.post(`/api/v1/incidents/${id}/timeline`, { message }, { headers: this.authHeaders() }),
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

  async verifyLogsSql(sql: string): Promise<SqlVerifyResponse> {
    return firstValueFrom(this.http.post<SqlVerifyResponse>('/api/v1/logs/sql/verify', { sql }));
  }

  async explainSpan(traceId: string, spanId: string): Promise<ExplainSpanResponse> {
    return firstValueFrom(
      this.http.post<ExplainSpanResponse>(
        '/api/v1/traces/explain',
        { traceId, spanId, byokModel: this.byokModel() },
        { headers: this.authHeaders() },
      ),
    );
  }

  async explainLogs(
    sql: string,
    rowCount: number,
    sampleRows: Array<Record<string, unknown>>,
  ): Promise<ExplainLogsResponse> {
    return firstValueFrom(
      this.http.post<ExplainLogsResponse>(
        '/api/v1/logs/explain',
        { sql, rowCount, sampleRows, byokModel: this.byokModel() },
        { headers: this.authHeaders() },
      ),
    );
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

  async fetchGraphqlIncidents(): Promise<{ incidents: GraphqlIncidentItem[]; slos: unknown[] }> {
    const res = await firstValueFrom(
      this.apollo.query<{ incidents: GraphqlIncidentItem[]; slos: unknown[] }>({
        query: INCIDENTS_GQL,
        fetchPolicy: 'network-only',
      }),
    );
    return {
      incidents: res.data?.incidents ?? [],
      slos: res.data?.slos ?? [],
    };
  }

  openRadarStream(onTick: (snap: TopologySnapshotResponse) => void): EventSource {
    const es = new EventSource('/api/v1/stream/radar');
    this.sseConnectionState.set('LIVE');
    es.addEventListener('radar-tick', (ev: MessageEvent<string>) => {
      try {
        const snap = JSON.parse(ev.data) as TopologySnapshotResponse;
        this.liveMeshStatus.set(snap.overall_status);
        this.sseConnectionState.set('LIVE');
        onTick(snap);
      } catch {
        // Ignore partial chunk on stream boundary
      }
    });
    es.onerror = () => {
      this.sseConnectionState.set('RECONNECTING');
    };
    return es;
  }
}
