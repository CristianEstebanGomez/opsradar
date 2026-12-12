package io.opsradar.security;

import io.opsradar.config.AppProperties;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private final AppProperties properties;
    private final ObjectProvider<StringRedisTemplate> redisProvider;
    private final Clock clock;
    private final Map<String, WindowCounter> localCounters = new ConcurrentHashMap<>();

    @Autowired
    public RateLimitFilter(AppProperties properties, ObjectProvider<StringRedisTemplate> redisProvider) {
        this(properties, redisProvider, Clock.systemUTC());
    }

    RateLimitFilter(AppProperties properties, ObjectProvider<StringRedisTemplate> redisProvider, Clock clock) {
        this.properties = properties;
        this.redisProvider = redisProvider;
        this.clock = clock;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (!properties.rateLimit().enabled()) {
            filterChain.doFilter(request, response);
            return;
        }

        String path = request.getRequestURI();
        if (!path.startsWith("/api/") && !path.startsWith("/graphql")) {
            filterChain.doFilter(request, response);
            return;
        }

        String clientIp = resolveClientIp(request);
        BucketSpec spec = classifyRequest(request, path);
        long epochMinute = clock.instant().getEpochSecond() / 60;
        String key = "opsradar:rl:" + spec.name() + ":" + clientIp + ":" + epochMinute;

        long count = incrementCounter(key, epochMinute);
        if (count > spec.limitPerMinute()) {
            response.setStatus(429);
            response.setHeader("Retry-After", "60");
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.getWriter().write("""
                    {"error":"RATE_LIMIT_EXCEEDED","message":"Too many requests for %s endpoints; retry in 60s."}
                    """.formatted(spec.name()));
            return;
        }

        filterChain.doFilter(request, response);
    }

    private BucketSpec classifyRequest(HttpServletRequest request, String path) {
        String method = request.getMethod();
        if (path.startsWith("/api/v1/logs/sql")
                || path.contains("/analyze")
                || path.startsWith("/api/v1/chaos")
                || path.startsWith("/api/v1/ingest")) {
            return new BucketSpec("compute", Math.max(5, properties.rateLimit().computePerMinute()));
        }
        if (path.startsWith("/graphql")) {
            boolean hasAuth = request.getHeader("Authorization") != null;
            return hasAuth
                    ? new BucketSpec("write", Math.max(10, properties.rateLimit().writePerMinute()))
                    : new BucketSpec("read", Math.max(60, properties.rateLimit().readPerMinute()));
        }
        if ("POST".equals(method) || "DELETE".equals(method) || "PATCH".equals(method)) {
            return new BucketSpec("write", Math.max(10, properties.rateLimit().writePerMinute()));
        }
        return new BucketSpec("read", Math.max(60, properties.rateLimit().readPerMinute()));
    }

    private long incrementCounter(String key, long epochMinute) {
        StringRedisTemplate redis = redisProvider.getIfAvailable();
        if (redis != null) {
            try {
                Long val = redis.opsForValue().increment(key);
                if (val != null && val == 1L) {
                    redis.expire(key, Duration.ofSeconds(65));
                }
                if (val != null) {
                    return val;
                }
            } catch (Exception ignored) {
                // In-memory counter fallback when Redis is unreachable
            }
        }
        WindowCounter wc = localCounters.compute(key, (k, existing) -> {
            if (existing == null || existing.minute != epochMinute) {
                return new WindowCounter(epochMinute);
            }
            return existing;
        });
        if (localCounters.size() > 2048) {
            localCounters.entrySet().removeIf(e -> e.getValue().minute < epochMinute - 1);
        }
        return wc.count.incrementAndGet();
    }

    private static String resolveClientIp(HttpServletRequest req) {
        String realIp = req.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return req.getRemoteAddr() == null ? "unknown" : req.getRemoteAddr();
    }

    private record BucketSpec(String name, int limitPerMinute) {}

    private static final class WindowCounter {
        final long minute;
        final AtomicInteger count = new AtomicInteger(0);

        WindowCounter(long minute) {
            this.minute = minute;
        }
    }
}
