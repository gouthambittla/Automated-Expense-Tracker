import { z } from "zod";

/**
 * Pure helpers for editing expenses and for per-user "remembered" categories
 * (merchant → category rules). No DB access here, so it's unit-tested directly.
 */

// Titles the app and SMS pipeline build: "Paid to X", "Received from X".
const TITLE_PREFIX = /^(paid to|received from)\s+/i;

/**
 * Normalized payee used to match rules: paidTo first, else the title without its
 * "Paid to"/"Received from" prefix. Generic titles ("Debit from SBI XX1234") have
 * no payee and give null, so a rule never matches every unnamed debit.
 */
export const merchantKey = (expense) => {
  const paidTo = expense.paidTo ?? expense.paid_to;
  let raw = paidTo && String(paidTo).trim() ? String(paidTo) : null;
  if (!raw) {
    const title = String(expense.title ?? "").trim();
    if (!TITLE_PREFIX.test(title)) return null;
    raw = title.replace(TITLE_PREFIX, "");
  }
  const key = raw.trim().replace(/\s+/g, " ").toLowerCase();
  return key || null;
};

/**
 * Category from the user's rules for a new expense, or null. Only for captured
 * expenses (SMS / AI): a category the user picked by hand is never overridden.
 */
export const ruleCategoryFor = (expense, rules) => {
  if ((expense.entryType ?? expense.entry_type) !== "expense") return null;
  if ((expense.sourceType ?? expense.source_type ?? "manual") === "manual") return null;
  const key = merchantKey(expense);
  if (!key) return null;
  const rule = rules.find((r) => r.match_key === key);
  return rule ? rule.category : null;
};

// camelCase request field → column. Only these can be changed.
const COLUMNS = {
  entryType: "entry_type",
  amount: "amount",
  currency: "currency",
  title: "title",
  category: "category",
  paidTo: "paid_to",
  paymentFor: "payment_for",
  paymentMethod: "payment_method",
  paymentDate: "payment_date",
  notes: "notes",
  isUserVerified: "is_user_verified",
};

const nonEmpty = (max) => z.string().trim().min(1).max(max);
const nullableText = (max) => z.string().trim().max(max).nullable();

const updateSchema = z
  .object({
    entryType: z.enum(["expense", "income", "paid_to_person"]).optional(),
    amount: z.coerce.number().finite().nonnegative().optional(),
    currency: nonEmpty(10).optional(),
    title: nullableText(150).optional(),
    category: nonEmpty(100).nullable().optional(),
    paidTo: nullableText(150).optional(),
    paymentFor: nullableText(200).optional(),
    paymentMethod: nullableText(50).optional(),
    paymentDate: z
      .string()
      .refine((v) => !Number.isNaN(Date.parse(v)), "paymentDate must be a date")
      .optional(),
    notes: z.string().max(2000).nullable().optional(),
    isUserVerified: z.boolean().optional(),
    rememberCategory: z.boolean().optional(),
  })
  .strict();

/**
 * Validates a PATCH body. Returns { ok: true, columns, values, rememberCategory }
 * with columns from a fixed whitelist (values go in as $n parameters), or
 * { ok: false, message }.
 */
export const buildExpenseUpdate = (body) => {
  const parsed = updateSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: `${issue.path.join(".") || "body"}: ${issue.message}` };
  }
  const { rememberCategory = false, ...fields } = parsed.data;
  // Keep the request's field order (zod returns schema order).
  const entries = Object.keys(body)
    .filter((k) => k in fields && fields[k] !== undefined)
    .map((k) => [k, fields[k]]);
  if (entries.length === 0) return { ok: false, message: "No fields to update" };
  if (rememberCategory && !fields.category) {
    return { ok: false, message: "rememberCategory needs a category" };
  }
  return {
    ok: true,
    columns: entries.map(([k]) => COLUMNS[k]),
    values: entries.map(([, v]) => v),
    rememberCategory,
  };
};
