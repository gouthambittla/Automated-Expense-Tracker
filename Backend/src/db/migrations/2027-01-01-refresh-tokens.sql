-- 2027-01-01: refresh_tokens table (stay logged in without re-entering a password).
-- Idempotent. Same DDL as the matching section at the end of ../schema.sql.
-- Apply BEFORE deploying the backend that uses it: login and register write to it.
-- Apply: psql "$DATABASE_URL" -f src/db/migrations/2027-01-01-refresh-tokens.sql
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens (user_id);
