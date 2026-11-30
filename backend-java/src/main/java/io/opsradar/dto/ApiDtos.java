package io.opsradar.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;

public final class ApiDtos {

    private ApiDtos() {}

    public record DemoTokenResponse(String token, String username, String role, long expiresInSeconds) {}

    public record ChaosInjectInput(
            @NotBlank @Pattern(regexp = "^(recover_all|db_pool_exhaustion|redis_latency_spike|payment_gateway_502|cpu_throttling)$")
            String scenario
    ) {}

    public record SqlQueryInput(@NotBlank @Size(min = 8, max = 2000) String sql) {}

    public record UpdateIncidentStatusInput(
            @NotBlank @Pattern(regexp = "^(OPEN|MITIGATED|RESOLVED)$") String status,
            @Size(max = 500) String note
    ) {}

    public record CreateTimelineNoteInput(
            @NotBlank @Size(max = 500) String message
    ) {}

    public record AnalyzeByokInput(
            String byokModel,
            @Size(max = 500) String question
    ) {}

    public record ExplainSpanInput(
            @NotBlank @Size(max = 64) String traceId,
            @NotBlank @Size(max = 80) String spanId,
            String byokModel
    ) {}

    public record ExplainLogsInput(
            @NotBlank @Size(min = 8, max = 2000) String sql,
            @Min(0) @Max(500) int rowCount,
            java.util.List<java.util.Map<String, Object>> sampleRows,
            String byokModel
    ) {}

    public record OtlpSpanInput(
            @NotBlank @Size(min = 2, max = 64) String service,
            @NotBlank @Size(min = 2, max = 120) String operation,
            double durationMs,
            @Min(100) @Max(599) int statusCode,
            @Size(max = 280) String errorMessage
    ) {}

    public record SloDefinitionView(
            Long id,
            String serviceName,
            double availabilityTargetPct,
            double latencyP99BudgetMs,
            int errorBudgetMinutes30d,
            String ownerTeam
    ) {}

    public record TimelineEventView(
            Long id,
            String actor,
            String eventType,
            String message,
            String createdAt
    ) {}

    public record IncidentView(
            Long id,
            String title,
            String severity,
            String status,
            String rootService,
            String scenario,
            String summary,
            String commanderUsername,
            Integer mttrSeconds,
            OffsetDateTime openedAt,
            OffsetDateTime resolvedAt
    ) {}

    public record ChaosActionResponse(
            io.opsradar.dto.EngineDtos.ChaosInjectResponse engineResult,
            IncidentView openedIncident
    ) {}
}
