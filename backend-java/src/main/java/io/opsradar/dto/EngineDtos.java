package io.opsradar.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
import java.util.Map;

public final class EngineDtos {

    private EngineDtos() {}

    public record ServiceNode(
            String service,
            String layer,
            double x,
            double y,
            double rps,
            @JsonProperty("error_rate_pct") double errorRatePct,
            @JsonProperty("p50_ms") double p50Ms,
            @JsonProperty("p95_ms") double p95Ms,
            @JsonProperty("p99_ms") double p99Ms,
            @JsonProperty("saturation_pct") double saturationPct,
            String status
    ) {}

    public record ServiceEdge(
            String source,
            String target,
            double rps,
            @JsonProperty("error_rate_pct") double errorRatePct,
            @JsonProperty("p99_ms") double p99Ms,
            String status
    ) {}

    public record TimeSeriesMetricPoint(
            @JsonProperty("minute_label") String minuteLabel,
            @JsonProperty("gateway_p99_ms") double gatewayP99Ms,
            @JsonProperty("checkout_p99_ms") double checkoutP99Ms,
            @JsonProperty("error_rate_pct") double errorRatePct,
            double rps
    ) {}

    public record TopologySnapshotResponse(
            @JsonProperty("active_chaos_scenario") String activeChaosScenario,
            @JsonProperty("active_chaos_target") String activeChaosTarget,
            @JsonProperty("overall_status") String overallStatus,
            String timestamp,
            @JsonProperty("compute_ms") double computeMs,
            List<ServiceNode> nodes,
            List<ServiceEdge> edges,
            List<TimeSeriesMetricPoint> timeseries
    ) {}

    public record ChaosInjectResponse(
            String scenario,
            @JsonProperty("target_service") String targetService,
            @JsonProperty("affected_services") List<String> affectedServices,
            @JsonProperty("suggested_incident_title") String suggestedIncidentTitle,
            String severity,
            @JsonProperty("root_cause_hint") String rootCauseHint,
            @JsonProperty("generated_spans") int generatedSpans,
            @JsonProperty("generated_logs") int generatedLogs
    ) {}

    public record TraceSpanItem(
            @JsonProperty("trace_id") String traceId,
            @JsonProperty("span_id") String spanId,
            @JsonProperty("parent_span_id") String parentSpanId,
            String service,
            String operation,
            @JsonProperty("start_offset_ms") double startOffsetMs,
            @JsonProperty("duration_ms") double durationMs,
            @JsonProperty("status_code") int statusCode,
            String status,
            @JsonProperty("error_message") String errorMessage,
            String timestamp
    ) {}

    public record TraceListResponse(
            List<TraceSpanItem> traces,
            @JsonProperty("selected_trace_id") String selectedTraceId,
            @JsonProperty("waterfall_spans") List<TraceSpanItem> waterfallSpans
    ) {}

    public record SqlLogQueryResponse(
            @JsonProperty("validated_sql") String validatedSql,
            List<String> columns,
            List<Map<String, Object>> rows,
            @JsonProperty("row_count") int rowCount,
            boolean truncated,
            @JsonProperty("query_ms") double queryMs
    ) {}

    public record SqlVerifyResponse(
            boolean allowed,
            String reason,
            @JsonProperty("sanitized_sql") String sanitizedSql
    ) {}

    public record ServiceAnomalyMetric(
            String service,
            @JsonProperty("baseline_p99_ms") double baselineP99Ms,
            @JsonProperty("current_p99_ms") double currentP99Ms,
            @JsonProperty("z_score") double zScore,
            @JsonProperty("error_rate_pct") double errorRatePct
    ) {}

    public record ConfigPatchSuggestion(
            String title,
            @JsonProperty("target_file") String targetFile,
            String diff
    ) {}

    public record AnalyzeIncidentResponse(
            @JsonProperty("incident_id") long incidentId,
            @JsonProperty("root_cause_service") String rootCauseService,
            @JsonProperty("causal_chain") List<String> causalChain,
            @JsonProperty("blast_radius") List<String> blastRadius,
            @JsonProperty("confidence_pct") int confidencePct,
            String source,
            String summary,
            String question,
            String answer,
            @JsonProperty("suggested_sql") String suggestedSql,
            @JsonProperty("config_patch") ConfigPatchSuggestion configPatch,
            List<ServiceAnomalyMetric> anomalies,
            @JsonProperty("evidence_trace_ids") List<String> evidenceTraceIds,
            @JsonProperty("evidence_log_samples") List<String> evidenceLogSamples,
            @JsonProperty("recommended_mitigations") List<String> recommendedMitigations,
            @JsonProperty("postmortem_markdown") String postmortemMarkdown,
            @JsonProperty("analyze_ms") double analyzeMs
    ) {}

    public record ExplainSpanResponse(
            @JsonProperty("trace_id") String traceId,
            @JsonProperty("span_id") String spanId,
            String service,
            @JsonProperty("share_of_trace_pct") double shareOfTracePct,
            String source,
            String explanation,
            @JsonProperty("suggested_sql") String suggestedSql
    ) {}

    public record ExplainLogsResponse(
            @JsonProperty("ai_status") String aiStatus,
            String source,
            String summary,
            @JsonProperty("next_sql") String nextSql
    ) {}

    public record OtlpSpanIngestResponse(
            @JsonProperty("trace_id") String traceId,
            @JsonProperty("span_id") String spanId,
            String service,
            @JsonProperty("indexed_total_spans") int indexedTotalSpans,
            String status
    ) {}
}
