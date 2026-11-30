import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ApolloTestingModule } from 'apollo-angular/testing';
import { OpsApiService } from './ops-api.service';

describe('OpsApiService', () => {
  let service: OpsApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ApolloTestingModule],
      providers: [OpsApiService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OpsApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('authenticates demo commander JWT and passes X-OpenRouter-Key header on RCA', async () => {
    const authPromise = service.ensureDemoAuth();
    const authReq = httpMock.expectOne('/api/v1/auth/demo-token');
    expect(authReq.request.method).toBe('POST');
    authReq.flush({ token: 'ops-jwt', username: 'sre-commander', role: 'COMMANDER', expiresInSeconds: 14400 });
    await authPromise;

    service.byokKey.set('sk-or-test-key');
    const rcaPromise = service.analyzeIncident(1, 'Explain bottleneck');
    const rcaReq = httpMock.expectOne('/api/v1/incidents/1/analyze');
    expect(rcaReq.request.headers.get('Authorization')).toBe('Bearer ops-jwt');
    expect(rcaReq.request.headers.get('X-OpenRouter-Key')).toBe('sk-or-test-key');
    expect(rcaReq.request.body.question).toBe('Explain bottleneck');
    rcaReq.flush({ incident_id: 1 });
    await rcaPromise;

    const verifyPromise = service.verifyLogsSql("SELECT * FROM read_text('/etc/passwd')");
    const verifyReq = httpMock.expectOne('/api/v1/logs/sql/verify');
    expect(verifyReq.request.method).toBe('POST');
    verifyReq.flush({ allowed: false, reason: 'Blocked AST read_text', sanitized_sql: null });
    const verdict = await verifyPromise;
    expect(verdict.allowed).toBe(false);
  });
});
