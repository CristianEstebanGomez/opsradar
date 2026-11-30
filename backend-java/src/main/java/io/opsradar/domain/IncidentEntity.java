package io.opsradar.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;

@Entity
@Table(name = "incidents")
public class IncidentEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 180)
    private String title;

    @Column(nullable = false, length = 16)
    private String severity;

    @Column(nullable = false, length = 24)
    private String status;

    @Column(name = "root_service", nullable = false, length = 64)
    private String rootService;

    @Column(nullable = false, length = 64)
    private String scenario;

    @Column(columnDefinition = "TEXT")
    private String summary;

    @Column(name = "commander_username", nullable = false, length = 80)
    private String commanderUsername;

    @Column(name = "mttr_seconds")
    private Integer mttrSeconds;

    @Column(name = "opened_at", nullable = false)
    private OffsetDateTime openedAt = OffsetDateTime.now();

    @Column(name = "resolved_at")
    private OffsetDateTime resolvedAt;

    public Long getId() { return id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public String getSeverity() { return severity; }
    public void setSeverity(String severity) { this.severity = severity; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getRootService() { return rootService; }
    public void setRootService(String rootService) { this.rootService = rootService; }
    public String getScenario() { return scenario; }
    public void setScenario(String scenario) { this.scenario = scenario; }
    public String getSummary() { return summary; }
    public void setSummary(String summary) { this.summary = summary; }
    public String getCommanderUsername() { return commanderUsername; }
    public void setCommanderUsername(String commanderUsername) { this.commanderUsername = commanderUsername; }
    public Integer getMttrSeconds() { return mttrSeconds; }
    public void setMttrSeconds(Integer mttrSeconds) { this.mttrSeconds = mttrSeconds; }
    public OffsetDateTime getOpenedAt() { return openedAt; }
    public void setOpenedAt(OffsetDateTime openedAt) { this.openedAt = openedAt; }
    public OffsetDateTime getResolvedAt() { return resolvedAt; }
    public void setResolvedAt(OffsetDateTime resolvedAt) { this.resolvedAt = resolvedAt; }
}
