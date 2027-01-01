CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  monthly_budget NUMERIC(12,2),
  daily_budget NUMERIC(12,2),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  entry_type VARCHAR(50) NOT NULL,
  source_type VARCHAR(50) NOT NULL DEFAULT 'manual',

  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',

  title VARCHAR(150),
  category VARCHAR(100),
  paid_to VARCHAR(150),
  payment_for VARCHAR(200),
  payment_method VARCHAR(50),
  payment_date TIMESTAMP NOT NULL,

  notes TEXT,
  payment_proof_url TEXT,

  source_text TEXT,
  ai_confidence NUMERIC(5,2),
  ai_raw_json JSONB,
  metadata JSONB,

  is_user_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
-- ── Added for edit/delete + remembered categories (safe to re-run) ───────────

-- Device fingerprint of the SMS an expense came from. One expense per SMS per user,
-- so re-syncing after a logout or reinstall can't create duplicates.
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS source_ref VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS expenses_user_source_ref_key
  ON expenses (user_id, source_ref) WHERE source_ref IS NOT NULL;

-- "Always use this category for this payee", saved when the user recategorizes.
-- match_key is the normalized payee (see services/expenseUpdates.js merchantKey).
CREATE TABLE IF NOT EXISTS category_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_key VARCHAR(150) NOT NULL,
  category VARCHAR(100) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, match_key)
);

-- ── Added for SMS feedback / retraining (safe to re-run) ─────────────────────
-- Also shipped standalone as migrations/2026-12-07-sms-feedback.sql.
-- How the user resolved each captured SMS: confirmed, edited, dismissed in review
-- (sent by the app), or edited/deleted after save (written by the expenses API).
-- Exported by AiModel for retraining. source_text holds transactional SMS only.
CREATE TABLE IF NOT EXISTS sms_feedback (
  id SERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expense_id UUID REFERENCES expenses(id) ON DELETE SET NULL,
  source_ref TEXT NOT NULL,
  sender TEXT,
  source_text TEXT NOT NULL,
  parser_output JSONB,
  model_output JSONB,
  final_values JSONB,
  outcome TEXT NOT NULL CHECK (outcome IN (
    'confirmed_unchanged', 'edited_in_review', 'dismissed',
    'edited_after_save', 'deleted_after_save'
  )),
  parser_version TEXT,
  model_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT sms_feedback_user_source_outcome_key UNIQUE (user_id, source_ref, outcome)
);
-- Export reads a user's feedback by time; expense deletes null out expense_id.
CREATE INDEX IF NOT EXISTS sms_feedback_user_created_idx
  ON sms_feedback (user_id, created_at);
CREATE INDEX IF NOT EXISTS sms_feedback_expense_id_idx
  ON sms_feedback (expense_id) WHERE expense_id IS NOT NULL;

-- ── Added for 6-month retention pruning & fast monthly queries (safe to re-run) ──
CREATE INDEX IF NOT EXISTS expenses_user_payment_date_idx
  ON expenses (user_id, payment_date DESC);
CREATE INDEX IF NOT EXISTS expenses_payment_date_idx
  ON expenses (payment_date);

-- ── Added for refresh tokens (safe to re-run) ───────────────────────────────
-- Also shipped standalone as migrations/2027-01-01-refresh-tokens.sql.
-- One row per logged-in device. Only the SHA-256 of the token is stored.
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens (user_id);
