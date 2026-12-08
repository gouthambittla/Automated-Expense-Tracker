-- 2026-12-07: sms_feedback table (hybrid on-device AI, feedback contract).
-- Idempotent. Same DDL as the matching section at the end of ../schema.sql.
-- Apply: psql -d expense_tracker -f src/db/migrations/2026-12-07-sms-feedback.sql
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
