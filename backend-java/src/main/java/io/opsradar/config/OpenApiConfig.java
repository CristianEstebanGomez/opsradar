package io.opsradar.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityScheme;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class OpenApiConfig {

    @Bean
    public OpenAPI opsRadarOpenApi() {
        return new OpenAPI()
                .info(new Info()
                        .title("OpsRadar SRE & AI Incident Commander API")
                        .version("0.1.0")
                        .description("Distributed OpenTelemetry radar, Chaos Fault Injection, SLO tracking, DuckDB Log SQL & AI Root-Cause Commander"))
                .schemaRequirement("bearerAuth", new SecurityScheme()
                        .type(SecurityScheme.Type.HTTP)
                        .scheme("bearer")
                        .bearerFormat("JWT"));
    }
}
