CREATE TABLE IF NOT EXISTS keepalive (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    last_ping TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO keepalive (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE keepalive ENABLE ROW LEVEL SECURITY;   -- sem policies: anon/authenticated sem acesso
REVOKE ALL ON keepalive FROM anon, authenticated;
