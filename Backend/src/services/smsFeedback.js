import { z } from "zod";

/**
 * SMS feedback: what the parser/model produced vs. what the user ended with.
 * Rows feed AiModel retraining (export_feedback.py). Contract:
 * docs/superpowers/specs/2026-12-07-hybrid-on-device-ai-design.md, "Feedback contract".
 *
 * Never log sourceText or rows from here: they hold raw SMS text.
 */

// Outcomes the app may send. edited_after_save / deleted_after_save are written
// only by the backend (expenseController update/delete).
export const CLIENT_OUTCOMES = ["confirmed_unchanged", "edited_in_review", "dismissed"];

const jsonObject = z.record(z.string(), z.unknown());

const finalValuesSchema = z.object({
  amount: z.number().finite().nonnegative(),
  direction: z.enum(["debit", "credit"]),
  counterparty: z.string().max(150).nullable().default(null),
  date: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "date must be an ISO-8601 date"),
  entryType: z.string().trim().min(1).max(50),
  category: z.string().max(100).nullable().default(null),
});

const feedbackSchema = z
  .object({
    sourceRef: z.string().trim().min(1).max(128),
    sender: z.string().max(64).nullable().default(null),
    sourceText: z.string().min(1).max(2000),
    parserOutput: jsonObject.nullable().default(null),
    modelOutput: jsonObject.nullable().default(null),
    finalValues: finalValuesSchema.nullable().default(null),
    outcome: z.enum(CLIENT_OUTCOMES),
    parserVersion: z.string().max(64).nullable().default(null),
    modelVersion: z.string().max(64).nullable().default(null),
  })
  .superRefine((v, ctx) => {
    if (v.outcome !== "dismissed" && v.finalValues === null) {
      ctx.addIssue({
        code: "custom",
        path: ["finalValues"],
        message: "finalValues is required unless outcome is dismissed",
      });
    }
  });

/**
 * Validates a POST /api/sms/feedback body.
 * Returns { ok: true, data } or { ok: false, errors: string[] } (same "path: message"
 * strings as expenseExtractionValidator). Dismissed rows never carry finalValues.
 */
export const parseFeedback = (body) => {
  const parsed = feedbackSchema.safeParse(body ?? undefined);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((e) => `${e.path.join(".") || "root"}: ${e.message}`),
    };
  }
  const data = parsed.data;
  if (data.outcome === "dismissed") data.finalValues = null;
  return { ok: true, data };
};

const TITLE_PREFIX = /^(paid to|received from)\s+/i;

/** An expenses row (snake_case, as returned by pg) in the FinalValues shape. */
export const expenseToFinalValues = (row) => {
  const title = String(row.title ?? "").trim();
  const paidTo = row.paid_to && String(row.paid_to).trim() ? String(row.paid_to).trim() : null;
  const fromTitle = TITLE_PREFIX.test(title) ? title.replace(TITLE_PREFIX, "").trim() || null : null;
  const date = row.payment_date instanceof Date ? row.payment_date : new Date(row.payment_date);
  return {
    amount: Number(row.amount),
    direction: row.entry_type === "income" ? "credit" : "debit",
    counterparty: paidTo ?? fromTitle,
    date: Number.isNaN(date.getTime()) ? null : date.toISOString(),
    entryType: row.entry_type,
    category: row.category ?? null,
  };
};

const toJson = (v) => (v === null || v === undefined ? null : JSON.stringify(v));
const stringOrNull = (v) => (typeof v === "string" && v.trim() ? v : null);

const INSERT_COLUMNS = `
  INSERT INTO sms_feedback (
    user_id, expense_id, source_ref, sender, source_text,
    parser_output, model_output, final_values, outcome,
    parser_version, model_version
  )`;

// Client outcomes: one row per (user, SMS, outcome); repeats are no-ops.
// expense_id links to the synced expense for this SMS when there is one.
export const INSERT_CLIENT_FEEDBACK_SQL = `${INSERT_COLUMNS}
  VALUES (
    $1::uuid,
    (SELECT id FROM expenses WHERE user_id = $1::uuid AND source_ref = $2::text LIMIT 1),
    $2::text, $3, $4, $5, $6, $7, $8, $9, $10
  )
  ON CONFLICT (user_id, source_ref, outcome) DO NOTHING
  RETURNING id, outcome;
`;

/** Parameters for INSERT_CLIENT_FEEDBACK_SQL from parseFeedback().data. */
export const clientFeedbackParams = (userId, d) => [
  userId,
  d.sourceRef,
  d.sender,
  d.sourceText,
  toJson(d.parserOutput),
  toJson(d.modelOutput),
  toJson(d.finalValues),
  d.outcome,
  d.parserVersion,
  d.modelVersion,
];

const AFTER_SAVE_SQL = {
  // A later edit of the same SMS replaces the final values; the first snapshot stays.
  edited_after_save: `${INSERT_COLUMNS}
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (user_id, source_ref, outcome)
    DO UPDATE SET final_values = EXCLUDED.final_values, created_at = NOW();`,
  deleted_after_save: `${INSERT_COLUMNS}
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    ON CONFLICT (user_id, source_ref, outcome) DO NOTHING;`,
};

/**
 * Records edited_after_save / deleted_after_save for an expense that came from an SMS.
 * Run it on the request's transaction client. `prior` is the row before the change,
 * `updated` the row after it (edits only). Skips rows without source_ref or
 * source_text. Returns true when a row was written.
 */
export const recordAfterSaveFeedback = async (db, { userId, outcome, prior, updated = null }) => {
  const sql = AFTER_SAVE_SQL[outcome];
  if (!sql) throw new Error(`unsupported after-save outcome: ${outcome}`);
  if (!prior?.source_ref || !prior?.source_text) return false;

  const metadata = prior.metadata && typeof prior.metadata === "object" ? prior.metadata : {};
  await db.query(sql, [
    userId,
    outcome === "deleted_after_save" ? null : prior.id,
    prior.source_ref,
    stringOrNull(metadata.sender),
    prior.source_text,
    toJson(expenseToFinalValues(prior)),
    toJson(prior.ai_raw_json),
    outcome === "edited_after_save" ? toJson(expenseToFinalValues(updated ?? prior)) : null,
    outcome,
    stringOrNull(metadata.parserVersion),
    stringOrNull(metadata.modelVersion),
  ]);
  return true;
};
