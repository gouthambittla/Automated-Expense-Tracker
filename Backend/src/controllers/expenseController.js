import { pool, query } from "../config/db.js";
import {
  buildExpenseUpdate,
  merchantKey,
  ruleCategoryFor,
} from "../services/expenseUpdates.js";
import { recordAfterSaveFeedback } from "../services/smsFeedback.js";
import {
  getRetentionCutoff,
  isWithinRetentionWindow,
  maybePruneExpiredData,
} from "../services/expenseRetention.js";

const validateCreateExpense = (body) => {
  const { entryType, amount, paymentDate, category, paidTo } = body;

  if (!entryType || typeof entryType !== "string") {
    return "entryType is required";
  }

  if (amount === undefined || amount === null || Number.isNaN(Number(amount))) {
    return "amount is required and must be a valid number";
  }

  if (Number(amount) < 0) {
    return "amount must be greater than or equal to 0";
  }

  if (!paymentDate) {
    return "paymentDate is required";
  }

  const normalizedEntryType = entryType.trim().toLowerCase();

  if (normalizedEntryType === "expense" && !category) {
    return "category is required for expense entry type";
  }

  if (normalizedEntryType === "paid_to_person" && !paidTo) {
    return "paidTo is required for paid_to_person entry type";
  }

  return null;
};

export const createExpense = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const {
      entryType,
      sourceType = "manual",
      amount,
      currency = "INR",
      title = null,
      category = null,
      paidTo = null,
      paymentFor = null,
      paymentMethod = null,
      paymentDate,
      notes = null,
      paymentProofUrl = null,
      sourceText = null,
      aiConfidence = null,
      aiRawJson = null,
      metadata = null,
      isUserVerified = false,
      sourceRef = null,
    } = req.body;

    const validationError = validateCreateExpense(req.body);

    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    if (sourceRef !== null && (typeof sourceRef !== "string" || sourceRef.length > 64)) {
      return res.status(400).json({ message: "sourceRef must be a string of at most 64 characters" });
    }

    if (!isWithinRetentionWindow(paymentDate)) {
      return res.status(400).json({ message: "Only transactions from the last 6 months can be saved" });
    }

    // A captured expense takes the category the user chose for this payee before.
    let finalCategory = category;
    if (sourceType !== "manual" && entryType === "expense") {
      const rules = await query(
        `SELECT match_key, category FROM category_rules WHERE user_id = $1`,
        [userId],
      );
      finalCategory = ruleCategoryFor(req.body, rules.rows) ?? category;
    }

    const insertQuery = `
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
        payment_proof_url,
        source_text,
        ai_confidence,
        ai_raw_json,
        metadata,
        is_user_verified,
        source_ref
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16, $17, $18, $19
      )
      ON CONFLICT (user_id, source_ref) WHERE source_ref IS NOT NULL DO NOTHING
      RETURNING *;
    `;

    const values = [
      userId,
      entryType,
      sourceType,
      Number(amount),
      currency,
      title,
      finalCategory,
      paidTo,
      paymentFor,
      paymentMethod,
      paymentDate,
      notes,
      paymentProofUrl,
      sourceText,
      aiConfidence,
      aiRawJson ? JSON.stringify(aiRawJson) : null,
      metadata ? JSON.stringify(metadata) : null,
      isUserVerified,
      sourceRef,
    ];

    const result = await query(insertQuery, values);

    if (result.rows.length === 0) {
      // Same SMS already recorded for this user: return it instead of a duplicate.
      const existing = await query(
        `SELECT * FROM expenses WHERE user_id = $1 AND source_ref = $2 LIMIT 1`,
        [userId, sourceRef],
      );
      return res.status(200).json({
        message: "Expense already recorded",
        duplicate: true,
        expense: existing.rows[0],
      });
    }

    return res.status(201).json({
      message: "Expense created successfully",
      expense: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
};

export const getExpenses = async (req, res, next) => {
  try {
    const userId = req.user.id;
    await maybePruneExpiredData().catch(() => {});
    const cutoff = getRetentionCutoff();

    const result = await query(
      `
      SELECT *
      FROM expenses
      WHERE user_id = $1 AND payment_date >= $2
      ORDER BY payment_date DESC, created_at DESC
      `,
      [userId, cutoff.toISOString()],
    );

    return res.status(200).json({
      message: "Expenses fetched successfully",
      expenses: result.rows,
    });
  } catch (error) {
    next(error);
  }
};

export const getExpenseById = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;

    const result = await query(
      `
      SELECT *
      FROM expenses
      WHERE id = $1 AND user_id = $2
      LIMIT 1
      `,
      [id, userId],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Expense not found" });
    }

    return res.status(200).json({
      message: "Expense fetched successfully",
      expense: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The user's expense rows whose payee matches `key` and whose category differs. */
const findRecategorizable = async (db, userId, key, category, excludeId = null) => {
  const rows = await db.query(
    `SELECT id, title, paid_to, category FROM expenses
     WHERE user_id = $1 AND entry_type = 'expense'`,
    [userId],
  );
  return rows.rows.filter(
    (r) => r.id !== excludeId && r.category !== category && merchantKey(r) === key,
  );
};

/**
 * PATCH /api/expenses/:id — change any editable field. With rememberCategory: true,
 * also saves "always use this category for this payee" and reports how many past
 * expenses from the same payee could be updated (the app offers that as a second step).
 */
export const updateExpense = async (req, res, next) => {
  const userId = req.user.id;
  const { id } = req.params;
  if (!UUID_RE.test(id)) return res.status(404).json({ message: "Expense not found" });

  const update = buildExpenseUpdate(req.body);
  if (!update.ok) return res.status(400).json({ message: update.message });

  const dateColIndex = update.columns.indexOf("payment_date");
  if (dateColIndex !== -1 && !isWithinRetentionWindow(update.values[dateColIndex])) {
    return res.status(400).json({ message: "Only transactions from the last 6 months can be saved" });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Row before the edit, locked: an SMS-sourced row needs it for the feedback snapshot.
    const before = await client.query(
      `SELECT * FROM expenses WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [id, userId],
    );
    if (before.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Expense not found" });
    }
    const prior = before.rows[0];

    // Column names come from the buildExpenseUpdate whitelist; values are parameters.
    const sets = update.columns.map((col, i) => `${col} = $${i + 3}`);
    const result = await client.query(
      `UPDATE expenses SET ${sets.join(", ")}, updated_at = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [id, userId, ...update.values],
    );
    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Expense not found" });
    }
    const expense = result.rows[0];

    let rule = null;
    let pastMatches = 0;
    const key = update.rememberCategory ? merchantKey(expense) : null;
    if (key) {
      await client.query(
        `INSERT INTO category_rules (user_id, match_key, category)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, match_key)
         DO UPDATE SET category = EXCLUDED.category, updated_at = NOW()`,
        [userId, key, expense.category],
      );
      rule = { key, category: expense.category };
      pastMatches = (await findRecategorizable(client, userId, key, expense.category, expense.id)).length;
    }

    await recordAfterSaveFeedback(client, {
      userId,
      outcome: "edited_after_save",
      prior,
      updated: expense,
    });

    await client.query("COMMIT");
    return res.status(200).json({
      message: "Expense updated successfully",
      expense,
      rule,
      pastMatches,
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    client.release();
  }
};

/** DELETE /api/expenses/:id — an SMS-sourced row leaves a deleted_after_save feedback row. */
export const deleteExpense = async (req, res, next) => {
  const userId = req.user.id;
  const { id } = req.params;
  if (!UUID_RE.test(id)) return res.status(404).json({ message: "Expense not found" });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const result = await client.query(
      `DELETE FROM expenses WHERE id = $1 AND user_id = $2 RETURNING *`,
      [id, userId],
    );
    if (result.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Expense not found" });
    }

    await recordAfterSaveFeedback(client, {
      userId,
      outcome: "deleted_after_save",
      prior: result.rows[0],
    });

    await client.query("COMMIT");
    return res.status(200).json({ message: "Expense deleted successfully", id });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    next(error);
  } finally {
    client.release();
  }
};

/**
 * POST /api/expenses/category-rules/apply { key, category } — sets `category` on the
 * user's past expenses from that payee (the "apply to N past expenses" step).
 */
export const applyCategoryRule = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { key, category } = req.body ?? {};
    if (typeof key !== "string" || !key.trim() || key.length > 150) {
      return res.status(400).json({ message: "key is required" });
    }
    if (typeof category !== "string" || !category.trim() || category.length > 100) {
      return res.status(400).json({ message: "category is required" });
    }

    const matches = await findRecategorizable({ query }, userId, key.trim().toLowerCase(), category.trim());
    if (matches.length === 0) return res.status(200).json({ message: "Nothing to update", updated: 0 });

    const result = await query(
      `UPDATE expenses SET category = $1, updated_at = NOW()
       WHERE user_id = $2 AND id = ANY($3::uuid[])`,
      [category.trim(), userId, matches.map((m) => m.id)],
    );
    return res.status(200).json({ message: "Expenses updated", updated: result.rowCount });
  } catch (error) {
    next(error);
  }
};
