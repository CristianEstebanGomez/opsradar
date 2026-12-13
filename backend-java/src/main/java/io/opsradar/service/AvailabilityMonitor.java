package io.opsradar.service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class AvailabilityMonitor {
    private static final int SLOW_THRESHOLD_MS = 2000;
    private final JdbcTemplate db;
    private final TransactionTemplate transactions;
    private final List<Target> targets;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();

    public AvailabilityMonitor(JdbcTemplate db, TransactionTemplate transactions,
            @Value("${opsradar.monitor.targets:}") String configuredTargets) {
        this.db = db;
        this.transactions = transactions;
        this.targets = Arrays.stream(configuredTargets.split(","))
                .filter(entry -> !entry.isBlank())
                .map(Target::parse)
                .toList();
    }

    @Scheduled(fixedDelayString = "${opsradar.monitor.interval-ms:30000}", initialDelay = 1000)
    public void checkServices() {
        for (Target target : targets) {
            var check = probe(target);
            if (check == null) {
                return;
            }
            transactions.executeWithoutResult(transaction -> record(target, check));
        }
    }

    private Check probe(Target target) {
        long started = System.nanoTime();
        boolean ok = false;
        String result;
        try {
            var request = HttpRequest.newBuilder(target.url()).GET().timeout(Duration.ofSeconds(5)).build();
            int status = client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
            result = "HTTP " + status;
            ok = status >= 200 && status < 300;
        } catch (java.net.http.HttpTimeoutException ex) {
            result = "Timed out";
        } catch (IOException ex) {
            result = "Connection failed";
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return null;
        }
        return new Check(ok, result, (int) Duration.ofNanos(System.nanoTime() - started).toMillis(),
                OffsetDateTime.now(ZoneOffset.UTC));
    }

    private void record(Target target, Check check) {
        db.update("""
                INSERT INTO monitor_daily (target_id, day, attempts, successes) VALUES (?, ?, 1, ?)
                ON CONFLICT (target_id, day) DO UPDATE SET
                    attempts = monitor_daily.attempts + 1,
                    successes = monitor_daily.successes + EXCLUDED.successes
                """, target.id(), check.at().toLocalDate(), check.ok() ? 1 : 0);
        db.update("DELETE FROM monitor_daily WHERE target_id = ? AND day < ?",
                target.id(), check.at().toLocalDate().minusDays(29));
        db.update("INSERT INTO monitor_sample VALUES (?, ?, ?, ?)",
                target.id(), check.at(), check.durationMs(), check.ok());
        db.update("DELETE FROM monitor_sample WHERE target_id = ? AND checked_at < ?",
                target.id(), check.at().minusMinutes(30));
        State previous = db.query("SELECT * FROM monitor_state WHERE target_id = ? FOR UPDATE",
                (rs, row) -> readState(rs), target.id()).stream().findFirst().orElse(null);
        int failures = check.ok() ? 0 : previous == null ? 1 : Math.min(2, previous.failures() + 1);
        int slowChecks = check.ok() && check.durationMs() >= SLOW_THRESHOLD_MS
                ? previous == null ? 1 : Math.min(2, previous.slowChecks() + 1) : 0;
        String status = check.ok() ? (slowChecks == 2 ? "DEGRADED" : "UP")
                : (failures == 2 ? "DOWN" : "CHECKING");
        String prior = previous == null ? "PENDING" : previous.status();
        var changed = status.equals(prior) ? previous.changedAt() : check.at();
        db.update("""
                INSERT INTO monitor_state
                    (target_id, status, consecutive_failures, consecutive_slow_checks, checked_at, changed_at, duration_ms, result)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (target_id) DO UPDATE SET
                    status = EXCLUDED.status, consecutive_failures = EXCLUDED.consecutive_failures,
                    consecutive_slow_checks = EXCLUDED.consecutive_slow_checks,
                    checked_at = EXCLUDED.checked_at, changed_at = EXCLUDED.changed_at,
                    duration_ms = EXCLUDED.duration_ms, result = EXCLUDED.result
                """, target.id(), status, failures, slowChecks, check.at(), changed, check.durationMs(), check.result());
        if (!status.equals(prior) && (status.equals("DOWN") || prior.equals("DOWN"))) {
            db.update("INSERT INTO monitor_event (target_id, status, occurred_at, result) VALUES (?, ?, ?, ?)",
                    target.id(), status.equals("DOWN") ? "DOWN" : "UP", check.at(), check.result());
        }
    }

    public Snapshot snapshot() {
        Map<String, State> states = db.query("SELECT * FROM monitor_state", (rs, row) -> readState(rs))
                .stream().collect(Collectors.toMap(State::id, Function.identity()));
        List<ServiceStatus> services = targets.stream().map(target ->
                new ServiceStatus(target.id(), target.name(), target.url().toString(), states.get(target.id()), history(target.id()))).toList();
        List<Event> events = db.query("""
                SELECT target_id, status, occurred_at, result FROM monitor_event ORDER BY id DESC LIMIT 100
                """, (rs, row) -> new Event(rs.getString(1), rs.getString(2),
                        rs.getObject(3, OffsetDateTime.class), rs.getString(4)))
                .stream().filter(event -> targets.stream().anyMatch(target -> target.id().equals(event.targetId())))
                .limit(12).toList();
        return new Snapshot(services, events);
    }

    private static State readState(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new State(rs.getString("target_id"), rs.getString("status"), rs.getInt("consecutive_failures"),
                rs.getInt("consecutive_slow_checks"),
                rs.getObject("checked_at", OffsetDateTime.class), rs.getObject("changed_at", OffsetDateTime.class),
                rs.getInt("duration_ms"), rs.getString("result"));
    }

    private record Check(boolean ok, String result, int durationMs, OffsetDateTime at) {}

    private record Target(String id, String name, URI url) {
        private static Target parse(String entry) {
            String[] parts = entry.trim().split("[|]", 3);
            if (parts.length != 3 || !parts[0].matches("[a-z0-9-]{1,40}") || parts[1].isBlank()) {
                throw new IllegalArgumentException("Expected monitor target as id|name|url");
            }
            URI url = URI.create(parts[2]);
            if (url.getHost() == null || url.getUserInfo() != null || url.getQuery() != null || url.getFragment() != null
                    || !List.of("http", "https").contains(url.getScheme())) {
                throw new IllegalArgumentException("Expected an HTTP monitor target without credentials or query");
            }
            return new Target(parts[0], parts[1], url);
        }
    }

    public record State(String id, String status, int failures, int slowChecks, OffsetDateTime checkedAt, OffsetDateTime changedAt,
            int durationMs, String result) {}
    public record ServiceStatus(String id, String name, String url, State state, History history) {}
    public record Sample(OffsetDateTime at, int ms, boolean ok) {}
    public record History(int weekChecks, int weekSuccess, int monthChecks, int monthSuccess, List<Sample> samples) {}

    private History history(String id) {
        var samples = db.query("""
                SELECT checked_at, elapsed_ms, ok FROM monitor_sample
                WHERE target_id = ? AND checked_at >= now() - interval '30 minutes'
                ORDER BY checked_at DESC LIMIT 30
                """, (rs, row) -> new Sample(rs.getObject(1, OffsetDateTime.class),
                        rs.getInt(2), rs.getBoolean(3)), id);
        return db.queryForObject("""
                SELECT sum(attempts) FILTER (WHERE day >= ?), sum(successes) FILTER (WHERE day >= ?),
                       sum(attempts), sum(successes) FROM monitor_daily WHERE target_id = ? AND day >= ?
                """, (rs, row) -> new History(rs.getInt(1), rs.getInt(2), rs.getInt(3), rs.getInt(4),
                        samples.reversed()), java.time.LocalDate.now(ZoneOffset.UTC).minusDays(6),
                java.time.LocalDate.now(ZoneOffset.UTC).minusDays(6), id,
                java.time.LocalDate.now(ZoneOffset.UTC).minusDays(29));
    }
    public record Event(String targetId, String status, OffsetDateTime occurredAt, String result) {}
    public record Snapshot(List<ServiceStatus> services, List<Event> events) {}
}
