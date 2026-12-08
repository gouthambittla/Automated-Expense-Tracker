import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// config/env.js throws without these. The pool never connects: connect() is faked.
process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
process.env.JWT_SECRET ??= "test-secret";

const { pool } = await import("../src/config/db.js");
const { updateExpense, deleteExpense } = await import("../src/controllers/expenseController.js");

const EXPENSE_ID = "0b3f8c2e-6a1d-4c7e-9f00-1234567890ab";

const smsRow = (over = {}) => ({
  id: EXPENSE_ID,
  user_id: "user-1",
  entry_type: "expense",
  source_type: "sms",
  amount: "250.00",
  title: "Paid to ZEPTO",
  category: "Food",
  paid_to: null,
  payment_date: new Date("2026-12-07T10:15:00.000Z"),
  source_text: "Rs.250.00 debited from a/c XX1234 to ZEPTO on 07-12-26",
  ai_raw_json: { AMOUNT: "250.00", MERCHANT: "ZEPTO" },
  metadata: { bank: "HDFC", sender: "VM-HDFCBK", modelVersion: "student-1" },
  source_ref: "ref-abc123",
  ...over,
});

// ── fake transaction client ──────────────────────────────────────────────────

let calls;
let prior; // row as stored before the request, or null when not found
let released;
beforeEach(() => {
  calls = [];
  prior = smsRow();
  released = false;
});

const client = {
  async query(text, params) {
    calls.push({ text, params });
    if (/^\s*SELECT \* FROM expenses/.test(text)) return { rows: prior ? [prior] : [], rowCount: prior ? 1 : 0 };
    if (/^\s*UPDATE expenses/.test(text)) {
      if (!prior) return { rows: [], rowCount: 0 };
      return { rows: [{ ...prior, category: "Shopping", amount: "260.00" }], rowCount: 1 };
    }
    if (/^\s*DELETE FROM expenses/.test(text)) return { rows: prior ? [prior] : [], rowCount: prior ? 1 : 0 };
    return { rows: [], rowCount: 1 };
  },
  release() { released = true; },
};
pool.connect = async () => client;
pool.query = async () => { throw new Error("must use the transaction client"); };

const fakeRes = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const call = async (handler, body) => {
  const res = fakeRes();
  let error = null;
  await handler({ user: { id: "user-1" }, params: { id: EXPENSE_ID }, body }, res, (e) => { error = e; });
  if (error) throw error;
  return res;
};

const feedbackCalls = () => calls.filter((c) => /sms_feedback/.test(c.text));
const statements = () => calls.map((c) => c.text.trim().split(/\s+/)[0]);

// Column order of the sms_feedback insert (see services/smsFeedback.js).
const fb = (params) => ({
  userId: params[0],
  expenseId: params[1],
  sourceRef: params[2],
  sender: params[3],
  sourceText: params[4],
  parserOutput: params[5] === null ? null : JSON.parse(params[5]),
  modelOutput: params[6] === null ? null : JSON.parse(params[6]),
  finalValues: params[7] === null ? null : JSON.parse(params[7]),
  outcome: params[8],
  parserVersion: params[9],
  modelVersion: params[10],
});

// ── PATCH ────────────────────────────────────────────────────────────────────

test("PATCH on an SMS expense writes an edited_after_save snapshot in the same transaction", async () => {
  const res = await call(updateExpense, { category: "Shopping", amount: 260 });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.expense.category, "Shopping");

  assert.deepEqual(statements(), ["BEGIN", "SELECT", "UPDATE", "INSERT", "COMMIT"]);
  assert.match(calls[1].text, /FOR UPDATE/);

  const [insert] = feedbackCalls();
  assert.match(insert.text, /ON CONFLICT \(user_id, source_ref, outcome\)\s+DO UPDATE SET final_values = EXCLUDED\.final_values, created_at = NOW\(\)/);
  const row = fb(insert.params);
  assert.equal(row.userId, "user-1");
  assert.equal(row.expenseId, EXPENSE_ID);
  assert.equal(row.sourceRef, "ref-abc123");
  assert.equal(row.sender, "VM-HDFCBK");
  assert.equal(row.sourceText, smsRow().source_text);
  assert.equal(row.outcome, "edited_after_save");
  assert.deepEqual(row.modelOutput, { AMOUNT: "250.00", MERCHANT: "ZEPTO" });
  assert.deepEqual(row.parserOutput, {
    amount: 250, direction: "debit", counterparty: "ZEPTO",
    date: "2026-12-07T10:15:00.000Z", entryType: "expense", category: "Food",
  });
  assert.deepEqual(row.finalValues, {
    amount: 260, direction: "debit", counterparty: "ZEPTO",
    date: "2026-12-07T10:15:00.000Z", entryType: "expense", category: "Shopping",
  });
  assert.equal(row.modelVersion, "student-1");
  assert.equal(released, true);
});

test("PATCH without a source_ref writes no feedback", async () => {
  prior = smsRow({ source_ref: null });
  const res = await call(updateExpense, { category: "Shopping" });
  assert.equal(res.statusCode, 200);
  assert.equal(feedbackCalls().length, 0);
  assert.deepEqual(statements(), ["BEGIN", "SELECT", "UPDATE", "COMMIT"]);
});

test("PATCH with a source_ref but no source_text writes no feedback", async () => {
  prior = smsRow({ source_text: null });
  const res = await call(updateExpense, { category: "Shopping" });
  assert.equal(res.statusCode, 200);
  assert.equal(feedbackCalls().length, 0);
});

test("PATCH on a missing expense rolls back and returns 404", async () => {
  prior = null;
  const res = await call(updateExpense, { category: "Shopping" });
  assert.equal(res.statusCode, 404);
  assert.deepEqual(statements(), ["BEGIN", "SELECT", "ROLLBACK"]);
  assert.equal(released, true);
});

// ── DELETE ───────────────────────────────────────────────────────────────────

test("DELETE on an SMS expense writes a deleted_after_save snapshot in the same transaction", async () => {
  const res = await call(deleteExpense);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { message: "Expense deleted successfully", id: EXPENSE_ID });

  assert.deepEqual(statements(), ["BEGIN", "DELETE", "INSERT", "COMMIT"]);
  const [insert] = feedbackCalls();
  assert.match(insert.text, /ON CONFLICT \(user_id, source_ref, outcome\) DO NOTHING/);
  const row = fb(insert.params);
  assert.equal(row.outcome, "deleted_after_save");
  assert.equal(row.finalValues, null);
  assert.equal(row.expenseId, null, "the expense is gone, so no FK to it");
  assert.equal(row.sourceRef, "ref-abc123");
  assert.equal(row.sourceText, smsRow().source_text);
  assert.equal(row.parserOutput.category, "Food");
  assert.deepEqual(row.modelOutput, { AMOUNT: "250.00", MERCHANT: "ZEPTO" });
  assert.equal(released, true);
});

test("DELETE without a source_ref writes no feedback", async () => {
  prior = smsRow({ source_ref: null });
  const res = await call(deleteExpense);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(statements(), ["BEGIN", "DELETE", "COMMIT"]);
});

test("DELETE on a missing expense rolls back and returns 404", async () => {
  prior = null;
  const res = await call(deleteExpense);
  assert.equal(res.statusCode, 404);
  assert.deepEqual(statements(), ["BEGIN", "DELETE", "ROLLBACK"]);
});
