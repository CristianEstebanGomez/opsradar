package io.opsradar.client;

import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import io.opsradar.config.AppProperties;
import io.opsradar.dto.EngineDtos.AnalyzeIncidentResponse;
import io.opsradar.dto.EngineDtos.ChaosInjectResponse;
import io.opsradar.dto.EngineDtos.ExplainLogsResponse;
import io.opsradar.dto.EngineDtos.ExplainSpanResponse;
import io.opsradar.dto.EngineDtos.OtlpSpanIngestResponse;
import io.opsradar.dto.EngineDtos.SqlLogQueryResponse;
import io.opsradar.dto.EngineDtos.SqlVerifyResponse;
import io.opsradar.dto.EngineDtos.TopologySnapshotResponse;
import io.opsradar.dto.EngineDtos.TraceListResponse;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
public class OpsEngineClient {

    private final RestClient restClient;

    public OpsEngineClient(AppProperties properties, RestClient.Builder builder) {
        HttpClient http1Client = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        this.restClient = builder
                .baseUrl(properties.engineUrl())
                .requestFactory(new JdkClientHttpRequestFactory(http1Client))
                .build();
    }

    @CircuitBreaker(name = "opsEngine")
    public TopologySnapshotResponse getTopology() {
        return restClient.get()
                .uri("/topology")
                .retrieve()
                .body(TopologySnapshotResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public ChaosInjectResponse injectChaos(String scenario) {
        return restClient.post()
                .uri("/chaos/inject")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("scenario", scenario))
                .retrieve()
                .body(ChaosInjectResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public TraceListResponse getTraces(String traceId, String service) {
        return restClient.get()
                .uri(uriBuilder -> {
                    var b = uriBuilder.path("/traces");
                    if (traceId != null && !traceId.isBlank()) {
                        b.queryParam("trace_id", traceId);
                    }
                    if (service != null && !service.isBlank()) {
                        b.queryParam("service", service);
                    }
                    return b.build();
                })
                .retrieve()
                .body(TraceListResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public SqlLogQueryResponse queryLogsSql(String sql) {
        return restClient.post()
                .uri("/logs/sql")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("sql", sql))
                .retrieve()
                .body(SqlLogQueryResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public SqlVerifyResponse verifyLogsSql(String sql) {
        return restClient.post()
                .uri("/logs/sql/verify")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("sql", sql))
                .retrieve()
                .body(SqlVerifyResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public AnalyzeIncidentResponse analyzeIncident(
            long id,
            String title,
            String targetService,
            String severity,
            String description,
            String byokKey,
            String byokModel,
            String question
    ) {
        Map<String, Object> body = new HashMap<>();
        body.put("incident_id", id);
        body.put("title", title);
        body.put("target_service", targetService);
        body.put("severity", severity);
        body.put("description", description == null ? "" : description);
        if (question != null && !question.isBlank()) {
            body.put("question", question.trim());
        }
        if (byokModel != null && !byokModel.isBlank()) {
            body.put("byok_model", byokModel);
        }

        var spec = restClient.post()
                .uri("/incidents/analyze")
                .contentType(MediaType.APPLICATION_JSON)
                .body(body);
        if (byokKey != null && !byokKey.isBlank()) {
            spec = spec.header("X-OpenRouter-Key", byokKey);
        }
        return spec.retrieve().body(AnalyzeIncidentResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public ExplainSpanResponse explainSpan(
            String traceId,
            String spanId,
            String byokKey,
            String byokModel
    ) {
        Map<String, Object> body = new HashMap<>();
        body.put("trace_id", traceId);
        body.put("span_id", spanId);
        if (byokModel != null && !byokModel.isBlank()) {
            body.put("byok_model", byokModel);
        }
        var spec = restClient.post().uri("/traces/explain").contentType(MediaType.APPLICATION_JSON).body(body);
        if (byokKey != null && !byokKey.isBlank()) {
            spec = spec.header("X-OpenRouter-Key", byokKey);
        }
        return spec.retrieve().body(ExplainSpanResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public ExplainLogsResponse explainLogs(
            String sql,
            int rowCount,
            List<Map<String, Object>> sampleRows,
            String byokKey,
            String byokModel
    ) {
        Map<String, Object> body = new HashMap<>();
        body.put("sql", sql);
        body.put("row_count", rowCount);
        body.put("sample_rows", sampleRows == null ? List.of() : sampleRows);
        if (byokModel != null && !byokModel.isBlank()) {
            body.put("byok_model", byokModel);
        }
        var spec = restClient.post().uri("/logs/explain").contentType(MediaType.APPLICATION_JSON).body(body);
        if (byokKey != null && !byokKey.isBlank()) {
            spec = spec.header("X-OpenRouter-Key", byokKey);
        }
        return spec.retrieve().body(ExplainLogsResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public OtlpSpanIngestResponse ingestSpan(Map<String, Object> payload) {
        return restClient.post()
                .uri("/ingest/span")
                .contentType(MediaType.APPLICATION_JSON)
                .body(payload)
                .retrieve()
                .body(OtlpSpanIngestResponse.class);
    }

    @CircuitBreaker(name = "opsEngine")
    public byte[] exportIncidentsCsv(List<Map<String, Object>> items) {
        return restClient.post()
                .uri("/export/incidents.csv")
                .contentType(MediaType.APPLICATION_JSON)
                .body(items)
                .retrieve()
                .body(byte[].class);
    }
}
