/**
 * SMS Ingestion Controller
 * POST /api/sms/extract
 *
 * Pipeline:
 *   1. Validate request body
 *   2. Call inference engine (local Python server)
 *   3. Block non-financial messages early
 *   4. Normalize extracted fields
 *   5. Validate normalized payload with Zod
 *   6. Route by confidence:
 *      >= 0.85 → auto-insert to DB (is_user_verified = false)
 *      < 0.85  → return payload with requiresReview = true (no DB write)
 */

import { query } from "../config/db.js";
import { extractFromSMS } from "../services/smsExtractorClient.js";
import { normalizeExtraction } from "../services/expenseNormalizer.js";
import { validateExtraction } from "../services/expenseExtractionValidator.js";
import { isWithinRetentionWindow } from "../services/expenseRetention.js";

const CONFIDENCE_THRESHOLD = 0.85;
const MODEL_VERSION = "distilbert-sms-v2";

const INSERT_EXPENSE_SQL = `
  INSERT INTO expenses (
    user_id,
    entry_type,
    source_type,
    amount,
    currency,
    title,
    category,
    paid_to,
    payment_for,
    payment_method,
    payment_date,
    notes,
    source_text,
    ai_confidence,
    ai_raw_json,
    metadata,
    is_user_verified
  )
  VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
    $11, $12, $13, $14, $15, $16, $17
  )
  RETURNING *;
`;

/**
 * POST /api/sms/extract
 * Body: { text: string, sender?: string }
 */
export const extractSMS = async (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== "object") {
      return res
        .status(400)
        .json({ message: "Request body is required and must be JSON" });
    }

    const { text, sender } = req.body;

    if (!text || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ message: "text is required" });
    }
    if (text.length > 2000) {
      return res.status(400).json({ message: "text exceeds maximum length" });
    }

    const rawText = text.trim();

    // ── Step 1: Run inference ──────────────────────────────────────────────
    let extracted;
    try {
      extracted = await extractFromSMS(rawText);
    } catch (err) {
      return res.status(503).json({
        message:
          "Inference service unavailable. Ensure AiModel server is running.",
        detail: err.message,
      });
    }

    // ── Step 2: Not a financial message — discard without DB write ─────────
    if (!extracted.isFinancial) {
      return res.status(200).json({
        isFinancial: false,
        message: "Message does not appear to be a financial transaction",
      });
    }

    // ── Step 3: Normalize ─────────────────────────────────────────────────
    const normalized = normalizeExtraction(extracted, rawText, {
      modelVersion: MODEL_VERSION,
      sender: sender || null,
    });

    // ── Step 4: Validate ──────────────────────────────────────────────────
    let validationResult;
    try {
      validationResult = validateExtraction(normalized);
    } catch (err) {
      console.error("Validation exception:", err);
      console.error(
        "Normalized payload:",
        JSON.stringify(normalized).slice(0, 1000),
      );
      return res.status(500).json({
        message: "Validation failed with exception",
        detail: err.message,
      });
    }

    const { valid, errors, data } = validationResult;

    if (!valid) {
      // Validation failure → route to review regardless of confidence
      return res.status(200).json({
        isFinancial: true,
        requiresReview: true,
        validationErrors: errors,
        extraction: normalized,
      });
    }

    // ── Step 5a: Low confidence → return for user review, no DB write ─────
    if (data.aiConfidence < CONFIDENCE_THRESHOLD) {
      return res.status(200).json({
        isFinancial: true,
        requiresReview: true,
        extraction: data,
      });
    }

    // ── Step 5b: High confidence → auto-insert ────────────────────────────
    if (!isWithinRetentionWindow(data.paymentDate)) {
      return res.status(400).json({
        message: "Only transactions from the last 6 months can be saved",
      });
    }

    const userId = req.user.id;

    const values = [
      userId,
      data.entryType,
      data.sourceType,
      data.amount,
      data.currency,
      data.title,
      data.category,
      data.paidTo,
      data.paymentFor,
      data.paymentMethod,
      data.paymentDate,
      data.notes,
      data.sourceText,
      data.aiConfidence,
      data.aiRawJson ? JSON.stringify(data.aiRawJson) : null,
      data.metadata ? JSON.stringify(data.metadata) : null,
      false, // is_user_verified — always false on auto-insert
    ];

    const result = await query(INSERT_EXPENSE_SQL, values);

    return res.status(201).json({
      isFinancial: true,
      requiresReview: false,
      message: "Expense auto-saved from SMS",
      expense: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/sms/confirm
 * Saves a previously reviewed extraction as a user-verified expense.
 * Body: extraction payload returned by /api/sms/extract (requiresReview: true)
 */
export const confirmSMSExtraction = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const payload = req.body;

    if (!payload || typeof payload !== "object") {
      return res
        .status(400)
        .json({ message: "Extraction payload is required" });
    }

    const { valid, errors, data } = validateExtraction({
      ...payload,
      sourceType: "sms_ai",
      isUserVerified: true,
    });

    if (!valid) {
      return res.status(400).json({ message: "Invalid payload", errors });
    }

    // amount is required when user confirms
    if (data.amount === null || data.amount === undefined) {
      return res.status(400).json({ message: "amount is required" });
    }

    if (!isWithinRetentionWindow(data.paymentDate)) {
      return res.status(400).json({
        message: "Only transactions from the last 6 months can be saved",
      });
    }

    const values = [
      userId,
      data.entryType,
      data.sourceType,
      data.amount,
      data.currency,
      data.title,
      data.category,
      data.paidTo,
      data.paymentFor,
      data.paymentMethod,
      data.paymentDate,
      data.notes,
      data.sourceText,
      data.aiConfidence,
      data.aiRawJson ? JSON.stringify(data.aiRawJson) : null,
      data.metadata ? JSON.stringify(data.metadata) : null,
      true, // is_user_verified = true on manual confirm
    ];

    const result = await query(INSERT_EXPENSE_SQL, values);

    return res.status(201).json({
      message: "Expense saved after user review",
      expense: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
};
