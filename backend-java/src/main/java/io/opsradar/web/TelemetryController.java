package io.opsradar.web;

import io.opsradar.client.OpsEngineClient;
import io.opsradar.dto.ApiDtos.ExplainLogsInput;
import io.opsradar.dto.ApiDtos.ExplainSpanInput;
import io.opsradar.dto.ApiDtos.OtlpSpanInput;
import io.opsradar.dto.ApiDtos.SloDefinitionView;
import io.opsradar.dto.ApiDtos.SqlQueryInput;
import io.opsradar.dto.EngineDtos.ExplainLogsResponse;
import io.opsradar.dto.EngineDtos.ExplainSpanResponse;
import io.opsradar.dto.EngineDtos.OtlpSpanIngestResponse;
import io.opsradar.dto.EngineDtos.SqlLogQueryResponse;
import io.opsradar.dto.EngineDtos.SqlVerifyResponse;
import io.opsradar.dto.EngineDtos.TopologySnapshotResponse;
import io.opsradar.dto.EngineDtos.TraceListResponse;
import io.opsradar.service.IncidentService;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/v1")
public class TelemetryController {

    private final OpsEngineClient engineClient;
    private final IncidentService incidentService;
    private final ScheduledExecutorService radarExecutor = Executors.newScheduledThreadPool(2);

    public TelemetryController(OpsEngineClient engineClient, IncidentService incidentService) {
        this.engineClient = engineClient;
        this.incidentService = incidentService;
    }

    @GetMapping("/topology")
    public TopologySnapshotResponse getTopology() {
        return engineClient.getTopology();
    }

    @GetMapping(value = "/stream/radar", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter streamRadar() {
        SseEmitter emitter = new SseEmitter(0L);
        var task = radarExecutor.scheduleAtFixedRate(() -> {
            try {
                TopologySnapshotResponse snap = engineClient.getTopology();
                emitter.send(SseEmitter.event().name("radar-tick").data(snap, MediaType.APPLICATION_JSON));
            } catch (IOException ex) {
                emitter.complete();
            } catch (Exception ex) {
                emitter.complete();
            }
        }, 0, 2000, TimeUnit.MILLISECONDS);

        emitter.onCompletion(() -> task.cancel(true));
        emitter.onTimeout(() -> {
            task.cancel(true);
            emitter.complete();
        });
        emitter.onError(ex -> task.cancel(true));
        return emitter;
    }

    @GetMapping("/traces")
    public TraceListResponse getTraces(
            @RequestParam(required = false) String traceId,
            @RequestParam(required = false) String service
    ) {
        return engineClient.getTraces(traceId, service);
    }

    @PostMapping("/logs/sql")
    public SqlLogQueryResponse queryLogsSql(@Valid @RequestBody SqlQueryInput input) {
        return engineClient.queryLogsSql(input.sql());
    }

    @PostMapping("/logs/sql/verify")
    public SqlVerifyResponse verifyLogsSql(@Valid @RequestBody SqlQueryInput input) {
        return engineClient.verifyLogsSql(input.sql());
    }

    @PostMapping("/traces/explain")
    public ExplainSpanResponse explainSpan(
            @Valid @RequestBody ExplainSpanInput input,
            @RequestHeader(value = "X-OpenRouter-Key", required = false) String byokKey
    ) {
        return engineClient.explainSpan(input.traceId(), input.spanId(), byokKey, input.byokModel());
    }

    @PostMapping("/logs/explain")
    public ExplainLogsResponse explainLogs(
            @Valid @RequestBody ExplainLogsInput input,
            @RequestHeader(value = "X-OpenRouter-Key", required = false) String byokKey
    ) {
        return engineClient.explainLogs(
                input.sql(), input.rowCount(), input.sampleRows(), byokKey, input.byokModel()
        );
    }

    @GetMapping("/slos")
    public List<SloDefinitionView> listSlos() {
        return incidentService.listSlos();
    }

    @PostMapping("/ingest/span")
    public OtlpSpanIngestResponse ingestSpan(@Valid @RequestBody OtlpSpanInput input) {
        Map<String, Object> payload = new HashMap<>();
        payload.put("service", input.service());
        payload.put("operation", input.operation());
        payload.put("duration_ms", input.durationMs());
        payload.put("status_code", input.statusCode());
        if (input.errorMessage() != null) {
            payload.put("error_message", input.errorMessage());
        }
        OtlpSpanIngestResponse res = engineClient.ingestSpan(payload);
        incidentService.recordOtlpAudit(
                res.traceId(), input.service(), input.operation(), input.statusCode(), input.durationMs()
        );
        return res;
    }
}
