package io.opsradar.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "opsradar")
public record AppProperties(
        String engineUrl,
        String jwtSecret,
        List<String> corsOrigins,
        RateLimitProperties rateLimit
) {
    public record RateLimitProperties(
            boolean enabled,
            int readPerMinute,
            int computePerMinute,
            int writePerMinute
    ) {}
}
