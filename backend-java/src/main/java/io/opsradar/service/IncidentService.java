package io.opsradar.service;

import io.opsradar.domain.IncidentEntity;
import io.opsradar.domain.IncidentTimelineEntity;
import io.opsradar.domain.OtlpIngestAuditEntity;
import io.opsradar.domain.SloDefinitionEntity;
import io.opsradar.dto.ApiDtos.IncidentView;
import io.opsradar.dto.ApiDtos.SloDefinitionView;
import io.opsradar.dto.ApiDtos.TimelineEventView;
import io.opsradar.dto.EngineDtos.ChaosInjectResponse;
import io.opsradar.repo.IncidentRepository;
import io.opsradar.repo.IncidentTimelineRepository;
import io.opsradar.repo.OtlpIngestAuditRepository;
import io.opsradar.repo.SloDefinitionRepository;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class IncidentService {

    private final IncidentRepository incidentRepo;
    private final IncidentTimelineRepository timelineRepo;
    private final SloDefinitionRepository sloRepo;
    private final OtlpIngestAuditRepository otlpRepo;

    public IncidentService(
            IncidentRepository incidentRepo,
            IncidentTimelineRepository timelineRepo,
            SloDefinitionRepository sloRepo,
            OtlpIngestAuditRepository otlpRepo
    ) {
        this.incidentRepo = incidentRepo;
        this.timelineRepo = timelineRepo;
        this.sloRepo = sloRepo;
        this.otlpRepo = otlpRepo;
    }

    public List<SloDefinitionView> listSlos() {
        return sloRepo.findAllByOrderByIdAsc().stream()
                .map(IncidentService::toSloView)
                .toList();
    }

    public List<IncidentView> listIncidents(String status) {
        List<IncidentEntity> rows = (status == null || status.isBlank())
                ? incidentRepo.findAllByOrderByOpenedAtDesc()
                : incidentRepo.findByStatusOrderByOpenedAtDesc(status.trim().toUpperCase());
        return rows.stream().map(IncidentService::toIncidentView).toList();
    }

    public IncidentEntity getRequiredIncident(Long id) {
        return incidentRepo.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Incident not found: " + id));
    }

    public Map<Long, List<TimelineEventView>> batchTimelineByIncidentIds(List<Long> ids) {
        List<IncidentTimelineEntity> all = timelineRepo.findByIncidentIdInOrderByCreatedAtAsc(ids);
        return all.stream()
                .collect(Collectors.groupingBy(
                        IncidentTimelineEntity::getIncidentId,
                        Collectors.mapping(IncidentService::toTimelineView, Collectors.toList())
                ));
    }

    @Transactional
    public IncidentView recordChaosIncident(String actor, ChaosInjectResponse chaos) {
        if ("recover_all".equals(chaos.scenario())) {
            List<IncidentEntity> active = incidentRepo.findByStatusOrderByOpenedAtDesc("OPEN");
            OffsetDateTime now = OffsetDateTime.now();
            for (IncidentEntity inc : active) {
                inc.setStatus("RESOLVED");
                inc.setResolvedAt(now);
                inc.setMttrSeconds((int) Math.max(1, Duration.between(inc.getOpenedAt(), now).getSeconds()));
                incidentRepo.save(inc);
                addTimeline(inc.getId(), actor, "RECOVERED", "Chaos injection cleared via recover_all; SLO baseline restored.");
            }
            return active.isEmpty() ? null : toIncidentView(active.get(0));
        }

        IncidentEntity entity = new IncidentEntity();
        entity.setTitle(chaos.suggestedIncidentTitle());
        entity.setSeverity(chaos.severity());
        entity.setStatus("OPEN");
        entity.setRootService(chaos.targetService() != null ? chaos.targetService() : "api-gateway");
        entity.setScenario(chaos.scenario());
        entity.setSummary(chaos.rootCauseHint());
        entity.setCommanderUsername(actor);
        IncidentEntity saved = incidentRepo.save(entity);

        addTimeline(saved.getId(), actor, "CHAOS_INJECTED",
                "Fault `" + chaos.scenario() + "` injected targeting `" + saved.getRootService() + "`.");
        return toIncidentView(saved);
    }

    @Transactional
    public IncidentView updateStatus(Long id, String actor, String status, String note) {
        IncidentEntity entity = getRequiredIncident(id);
        entity.setStatus(status);
        if ("RESOLVED".equals(status) && entity.getResolvedAt() == null) {
            OffsetDateTime now = OffsetDateTime.now();
            entity.setResolvedAt(now);
            entity.setMttrSeconds((int) Math.max(1, Duration.between(entity.getOpenedAt(), now).getSeconds()));
        }
        IncidentEntity saved = incidentRepo.save(entity);
        String msg = (note != null && !note.isBlank()) ? note.trim() : ("Incident transitioned to " + status);
        addTimeline(id, actor, status, msg);
        return toIncidentView(saved);
    }

    @Transactional
    public TimelineEventView addTimeline(Long incidentId, String actor, String eventType, String message) {
        getRequiredIncident(incidentId);
        IncidentTimelineEntity ev = new IncidentTimelineEntity();
        ev.setIncidentId(incidentId);
        ev.setActor(actor);
        ev.setEventType(eventType);
        ev.setMessage(message);
        return toTimelineView(timelineRepo.save(ev));
    }

    @Transactional
    public void recordOtlpAudit(String traceId, String service, String operation, int statusCode, double durationMs) {
        OtlpIngestAuditEntity audit = new OtlpIngestAuditEntity();
        audit.setTraceId(traceId);
        audit.setServiceName(service);
        audit.setOperation(operation);
        audit.setStatusCode(statusCode);
        audit.setDurationMs(durationMs);
        otlpRepo.save(audit);
    }

    public List<OtlpIngestAuditEntity> recentAudits() {
        return otlpRepo.findTop20ByOrderByIngestedAtDesc();
    }

    public static IncidentView toIncidentView(IncidentEntity e) {
        return new IncidentView(
                e.getId(), e.getTitle(), e.getSeverity(), e.getStatus(), e.getRootService(),
                e.getScenario(), e.getSummary(), e.getCommanderUsername(), e.getMttrSeconds(),
                e.getOpenedAt(), e.getResolvedAt()
        );
    }

    private static TimelineEventView toTimelineView(IncidentTimelineEntity t) {
        return new TimelineEventView(
                t.getId(), t.getActor(), t.getEventType(), t.getMessage(), t.getCreatedAt().toString()
        );
    }

    private static SloDefinitionView toSloView(SloDefinitionEntity s) {
        return new SloDefinitionView(
                s.getId(), s.getServiceName(), s.getAvailabilityTargetPct(),
                s.getLatencyP99BudgetMs(), s.getErrorBudgetMinutes30d(), s.getOwnerTeam()
        );
    }
}
