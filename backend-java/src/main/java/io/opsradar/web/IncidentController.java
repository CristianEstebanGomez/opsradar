package io.opsradar.web;

import io.opsradar.client.OpsEngineClient;
import io.opsradar.domain.IncidentEntity;
import io.opsradar.dto.ApiDtos.AnalyzeByokInput;
import io.opsradar.dto.ApiDtos.ChaosActionResponse;
import io.opsradar.dto.ApiDtos.ChaosInjectInput;
import io.opsradar.dto.ApiDtos.CreateTimelineNoteInput;
import io.opsradar.dto.ApiDtos.IncidentView;
import io.opsradar.dto.ApiDtos.TimelineEventView;
import io.opsradar.dto.ApiDtos.UpdateIncidentStatusInput;
import io.opsradar.dto.EngineDtos.AnalyzeIncidentResponse;
import io.opsradar.dto.EngineDtos.ChaosInjectResponse;
import io.opsradar.service.IncidentService;
import jakarta.validation.Valid;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class IncidentController {

    private final OpsEngineClient engineClient;
    private final IncidentService incidentService;

    public IncidentController(OpsEngineClient engineClient, IncidentService incidentService) {
        this.engineClient = engineClient;
        this.incidentService = incidentService;
    }

    @GetMapping("/incidents")
    public List<IncidentView> listIncidents(@RequestParam(required = false) String status) {
        return incidentService.listIncidents(status);
    }

    @PostMapping("/chaos/inject")
    @PreAuthorize("isAuthenticated()")
    public ChaosActionResponse injectChaos(Authentication auth, @Valid @RequestBody ChaosInjectInput input) {
        ChaosInjectResponse res = engineClient.injectChaos(input.scenario());
        IncidentView inc = incidentService.recordChaosIncident(auth.getName(), res);
        return new ChaosActionResponse(res, inc);
    }

    @PostMapping("/incidents/{id}/analyze")
    @PreAuthorize("isAuthenticated()")
    public AnalyzeIncidentResponse analyzeIncident(
            Authentication auth,
            @PathVariable Long id,
            @RequestHeader(value = "X-OpenRouter-Key", required = false) String byokKey,
            @RequestBody(required = false) AnalyzeByokInput input
    ) {
        IncidentEntity inc = incidentService.getRequiredIncident(id);
        String question = input == null ? null : input.question();
        AnalyzeIncidentResponse res = engineClient.analyzeIncident(
                inc.getId(),
                inc.getTitle(),
                inc.getRootService(),
                inc.getSeverity(),
                inc.getSummary(),
                byokKey,
                input == null ? null : input.byokModel(),
                question
        );
        String evType = (question != null && !question.isBlank()) ? "AI_COMMANDER_QUERY" : "AI_RCA_GENERATED";
        String evMsg = (question != null && !question.isBlank())
                ? "AI Commander answered prompt \"" + question.trim() + "\" on `" + res.rootCauseService() + "`."
                : "AI Commander (" + res.source() + ", confidence=" + res.confidencePct()
                        + "%) isolated root cause on `" + res.rootCauseService() + "`.";
        incidentService.addTimeline(id, auth.getName(), evType, evMsg);
        return res;
    }

    @PatchMapping("/incidents/{id}/status")
    @PreAuthorize("isAuthenticated()")
    public IncidentView updateStatus(
            Authentication auth,
            @PathVariable Long id,
            @Valid @RequestBody UpdateIncidentStatusInput input
    ) {
        return incidentService.updateStatus(id, auth.getName(), input.status(), input.note());
    }

    @PostMapping("/incidents/{id}/timeline")
    @PreAuthorize("isAuthenticated()")
    public TimelineEventView addTimelineNote(
            Authentication auth,
            @PathVariable Long id,
            @Valid @RequestBody CreateTimelineNoteInput input
    ) {
        return incidentService.addTimeline(id, auth.getName(), "ENGINEER_NOTE", input.message().trim());
    }

    @GetMapping("/export/incidents.csv")
    public ResponseEntity<byte[]> exportCsv() {
        List<Map<String, Object>> payload = incidentService.listIncidents(null).stream()
                .map(i -> {
                    Map<String, Object> m = new HashMap<>();
                    m.put("id", i.id());
                    m.put("title", i.title());
                    m.put("severity", i.severity());
                    m.put("status", i.status());
                    m.put("root_service", i.rootService());
                    m.put("mttr_seconds", i.mttrSeconds());
                    m.put("summary", i.summary());
                    return m;
                })
                .toList();
        byte[] csv = engineClient.exportIncidentsCsv(payload);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"opsradar_incidents.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=utf-8"))
                .body(csv);
    }
}
