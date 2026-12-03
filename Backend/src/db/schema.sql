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
