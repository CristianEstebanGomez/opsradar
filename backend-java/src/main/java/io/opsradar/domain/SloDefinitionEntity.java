package io.opsradar.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "slo_definitions")
public class SloDefinitionEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "service_name", nullable = false, unique = true, length = 64)
    private String serviceName;

    @Column(name = "availability_target_pct", nullable = false)
    private double availabilityTargetPct;

    @Column(name = "latency_p99_budget_ms", nullable = false)
    private double latencyP99BudgetMs;

    @Column(name = "error_budget_minutes_30d", nullable = false)
    private int errorBudgetMinutes30d;

    @Column(name = "owner_team", nullable = false, length = 64)
    private String ownerTeam;

    public Long getId() { return id; }
    public String getServiceName() { return serviceName; }
    public double getAvailabilityTargetPct() { return availabilityTargetPct; }
    public double getLatencyP99BudgetMs() { return latencyP99BudgetMs; }
    public int getErrorBudgetMinutes30d() { return errorBudgetMinutes30d; }
    public String getOwnerTeam() { return ownerTeam; }
}
