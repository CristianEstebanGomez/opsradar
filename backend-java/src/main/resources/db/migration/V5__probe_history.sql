CREATE TABLE monitor_daily (
    target_id text NOT NULL, day date NOT NULL,
    attempts integer NOT NULL, successes integer NOT NULL,
    PRIMARY KEY (target_id, day)
);
CREATE TABLE monitor_sample (
    target_id text NOT NULL, checked_at timestamptz NOT NULL,
    elapsed_ms integer NOT NULL, ok boolean NOT NULL,
    PRIMARY KEY (target_id, checked_at)
);
