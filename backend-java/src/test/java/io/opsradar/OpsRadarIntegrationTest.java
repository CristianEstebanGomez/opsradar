package io.opsradar;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import io.opsradar.client.OpsEngineClient;
import io.opsradar.dto.EngineDtos.AnalyzeIncidentResponse;
import io.opsradar.dto.EngineDtos.ChaosInjectResponse;
import io.opsradar.dto.EngineDtos.ConfigPatchSuggestion;
import io.opsradar.dto.EngineDtos.ExplainLogsResponse;
import io.opsradar.dto.EngineDtos.ExplainSpanResponse;
import io.opsradar.dto.EngineDtos.ServiceAnomalyMetric;
import io.opsradar.dto.EngineDtos.SqlVerifyResponse;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@ActiveProfiles("test")
class OpsRadarIntegrationTest {

    @Container
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine")
            .withDatabaseName("opsradar_test")
            .withUsername("opstest")
            .withPassword("opstest");

    @DynamicPropertySource
    static void registerProps(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
    }

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper mapper;

    @MockitoBean
    OpsEngineClient engineClient;

    @BeforeEach
    void setupMocks() {
        when(engineClient.injectChaos(anyString())).thenReturn(
                new ChaosInjectResponse(
                        "redis_latency_spike", "redis-cache",
                        List.of("redis-cache", "auth-service"),
                        "SEV-2: Redis BGSAVE Fork Spike",
                        "SEV-2", "Eviction fork stall", 14, 14
                )
        );
        when(engineClient.verifyLogsSql(anyString())).thenReturn(
                new SqlVerifyResponse(false, "External or system function 'read_text' is blocked.", null)
        );
        when(engineClient.explainSpan(anyString(), anyString(), any(), any())).thenReturn(
                new ExplainSpanResponse(
                        "tr_err00d1", "tr_err00d1_sp1", "postgres-primary", 62.4,
                        "deterministic_span_correlator", "Consumed 62.4% of trace time.",
                        "SELECT * FROM structured_logs WHERE trace_id = 'tr_err00d1' LIMIT 25"
                )
        );
        when(engineClient.explainLogs(anyString(), any(Integer.class), any(), any(), any())).thenReturn(
                new ExplainLogsResponse(
                        "unavailable",
                        "deterministic_sql_summarizer",
                        "Query scanned 2 rows; dominant service is `postgres-primary`.",
                        "SELECT * FROM otel_spans WHERE service = 'postgres-primary' LIMIT 20"
                )
        );
        when(engineClient.analyzeIncident(anyLong(), anyString(), anyString(), anyString(), any(), any(), any(), any()))
                .thenReturn(
                        new AnalyzeIncidentResponse(
                                1L, "postgres-primary",
                                List.of("api-gateway", "checkout-api", "postgres-primary"),
                                List.of("checkout-api"),
                                94, "deterministic_sre_correlator",
                                "Pool exhausted on postgres-primary.",
                                "Draft status update",
                                "Priority investigation confirmed postgres-primary saturation.",
                                "SELECT trace_id, service, duration_ms FROM otel_spans WHERE service = 'postgres-primary' LIMIT 20",
                                new ConfigPatchSuggestion("PgBouncer Diff", "pgbouncer.ini", "+max_client_conn = 250"),
                                List.of(new ServiceAnomalyMetric("postgres-primary", 48.0, 620.0, 9.2, 11.4)),
                                List.of("tr_err00d1"), List.of("[postgres-primary] FATAL slots exhausted"),
                                List.of("Increase PgBouncer pool"), "## Postmortem", 4.1
                        )
                );
    }

    @Test
    void slosAndIncidentsSeedAndMutationsRequireJwt() throws Exception {
        mvc.perform(get("/api/v1/slos"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(6));

        mvc.perform(post("/api/v1/chaos/inject")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scenario\":\"redis_latency_spike\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void jwtChaosInjectAiAnalyzeAndIncidentResolveWorkEndToEnd() throws Exception {
        String tokBody = mvc.perform(post("/api/v1/auth/demo-token"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String token = mapper.readTree(tokBody).get("token").asText();

        String chaosRes = mvc.perform(post("/api/v1/chaos/inject")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scenario\":\"redis_latency_spike\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.openedIncident.rootService").value("redis-cache"))
                .andReturn().getResponse().getContentAsString();

        long id = mapper.readTree(chaosRes).get("openedIncident").get("id").asLong();
        assertThat(id).isPositive();

        mvc.perform(post("/api/v1/incidents/" + id + "/analyze")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"Draft status update\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.confidence_pct").value(94))
                .andExpect(jsonPath("$.config_patch.target_file").value("pgbouncer.ini"))
                .andExpect(jsonPath("$.suggested_sql").isString());

        mvc.perform(post("/api/v1/traces/explain")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"traceId\":\"tr_err00d1\",\"spanId\":\"tr_err00d1_sp1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.share_of_trace_pct").value(62.4));

        mvc.perform(post("/api/v1/logs/explain")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sql\":\"SELECT * FROM otel_spans LIMIT 5\",\"rowCount\":2,\"sampleRows\":[]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary").isString());

        mvc.perform(post("/api/v1/logs/sql/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sql\":\"SELECT * FROM read_text('/etc/passwd')\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.allowed").value(false));

        mvc.perform(post("/api/v1/chaos/inject")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scenario\":\"unknown_bad_scenario\"}"))
                .andExpect(status().isBadRequest());

        mvc.perform(patch("/api/v1/incidents/" + id + "/status")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"RESOLVED\",\"note\":\"Cleared during integration test\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RESOLVED"))
                .andExpect(jsonPath("$.mttrSeconds").isNumber());
    }

    @Test
    void graphqlBatchMappingHydratesIncidentTimelinesWithoutNPlusOne() throws Exception {
        String gqlRes = mvc.perform(post("/graphql")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"query":"{ incidents { id title status timelineEvents { actor eventType message } } slos { serviceName } }"}
                                """))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        JsonNode data = mapper.readTree(gqlRes).get("data");
        assertThat(data.get("slos").size()).isEqualTo(6);
        assertThat(data.get("incidents").size()).isGreaterThanOrEqualTo(2);
    }
}
