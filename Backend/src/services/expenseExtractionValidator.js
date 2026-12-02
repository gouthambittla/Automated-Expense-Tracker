/**
 * Expense Extraction Validator
 * Validates normalized extraction output against a strict schema
 * BEFORE any database write occurs.
 * Returns { valid: boolean, errors: string[], data: object | null }
 */

import { z } from "zod";

const VALID_ENTRY_TYPES = [
  "expense",
  "income",
  "paid_to_person",
  "subscription",
  "emi",
];
const VALID_SOURCE_TYPES = ["manual", "sms_ai", "message_ai"];
const VALID_CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "JPY"];

const ExtractionSchema = z.object({
  entryType: z.string().refine((v) => VALID_ENTRY_TYPES.includes(v), {
    message: `entryType must be one of: ${VALID_ENTRY_TYPES.join(", ")}`,
  }),

  sourceType: z.string().refine((v) => VALID_SOURCE_TYPES.includes(v), {
    message: `sourceType must be one of: ${VALID_SOURCE_TYPES.join(", ")}`,
  }),

  amount: z
    .number({ error: "amount is required" })
    .nonnegative("amount must be >= 0")
    .max(99_999_999.99, "amount exceeds maximum allowed value"),

  currency: z
    .string()
    .refine((v) => VALID_CURRENCIES.includes(v), {
      message: `currency must be one of: ${VALID_CURRENCIES.join(", ")}`,
    })
    .default("INR"),

  title: z.string().max(150).nullable().optional(),

  category: z.string().max(100).nullable().optional(),

  paidTo: z.string().max(150).nullable().optional(),

  paymentFor: z.string().max(200).nullable().optional(),

  paymentMethod: z.string().max(50).nullable().optional(),

  paymentDate: z.string().refine((v) => !isNaN(new Date(v).getTime()), {
    message: "paymentDate must be a valid ISO timestamp",
  }),

  notes: z.string().nullable().optional(),

  sourceText: z.string().min(1, "sourceText must not be empty"),

  aiConfidence: z
    .number()
    .min(0)
    .max(1)
    .refine((v) => v !== undefined, { message: "aiConfidence is required" }),

  aiRawJson: z.record(z.string(), z.unknown()).nullable().optional(),

  metadata: z.record(z.string(), z.unknown()).nullable().optional(),

  isUserVerified: z.boolean().default(false),
});

/**
 * Validate a normalized expense payload before DB insert.
 *
 * @param {object} payload - Output from expenseNormalizer.normalizeExtraction()
 * @returns {{ valid: boolean, errors: string[], data: object | null }}
 */
export function validateExtraction(payload) {
  // JSON round-trip strips non-plain values (class instances, undefined fields)
  // so the schema only ever sees what will be stored as JSON
  let sanitized;
  try {
    sanitized = JSON.parse(JSON.stringify(payload ?? {}));
  } catch (_) {
    sanitized = {};
    for (const k of Object.keys(payload || {})) {
      const v = payload[k];
      if (v === null || typeof v !== "object") sanitized[k] = v;
      else {
        try {
          sanitized[k] = JSON.parse(JSON.stringify(v));
        } catch (_) {
          /* skip */
        }
      }
    }
  }

  try {
    const result = ExtractionSchema.safeParse(sanitized);

    if (!result.success) {
      const errors = result.error.issues.map(
        (e) => `${e.path.join(".") || "root"}: ${e.message}`,
      );
      return { valid: false, errors, data: null };
    }

    return { valid: true, errors: [], data: result.data };
  } catch (err) {
    console.error("Zod validation threw an exception:", err);
    console.error(
      "Sanitized payload:",
      JSON.stringify(sanitized).slice(0, 2000),
    );
    return { valid: false, errors: [err.message || String(err)], data: null };
  }
}
