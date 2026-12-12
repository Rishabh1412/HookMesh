CREATE TABLE api_keys (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    key_prefix  text NOT NULL,
    key_hash    bytea NOT NULL UNIQUE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    revoked_at  timestamptz
);

CREATE TABLE endpoints (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    api_key_id  uuid NOT NULL REFERENCES api_keys(id) ON DELETE RESTRICT,
    url         text NOT NULL CHECK (url LIKE 'https://%' AND length(url) <= 2048),
    secret_encrypted bytea NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    disabled_at timestamptz
);

CREATE TABLE events (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    api_key_id uuid NOT NULL REFERENCES api_keys(id) ON DELETE RESTRICT,
    type       text NOT NULL,
    payload    jsonb NOT NULL,
    idempotency_key text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (api_key_id, idempotency_key)
);

CREATE TABLE deliveries (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id   uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    endpoint_id uuid NOT NULL REFERENCES endpoints(id) ON DELETE RESTRICT,
    status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_flight', 'succeeded', 'dead')),
    attempt_count int NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    locked_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(event_id, endpoint_id)
);

CREATE INDEX idx_deliveries_ready ON deliveries (next_attempt_at) WHERE status = 'pending';
CREATE INDEX idx_endpoints_api_key ON endpoints (api_key_id);
CREATE INDEX idx_deliveries_endpoint ON deliveries (endpoint_id);
CREATE INDEX idx_deliveries_expired_lease ON deliveries (locked_until) WHERE status = 'in_flight';

CREATE TABLE attempts(
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    delivery_id uuid NOT NULL REFERENCES deliveries(id) ON DELETE CASCADE,
    attempt_number int NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    duration_ms int NOT NULL,
    status_code int,
    error       text,
    response_snippet text CHECK (length(response_snippet) <= 2048),
    UNIQUE(delivery_id, attempt_number)
);