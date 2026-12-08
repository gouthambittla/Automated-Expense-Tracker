import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// config/env.js throws without these. The pool is created but never connects:
// its query/connect methods are replaced by the fake below before any call.
process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
process.env.JWT_SECRET ??= "test-secret";

const { pool } = await import("../src/config/db.js");
const { submitSmsFeedback } = await import("../src/controllers/smsFeedback.controller.js");
const { parseFeedback, expenseToFinalValues } = await import("../src/services/smsFeedback.js");

// ── fake db / req / res ──────────────────────────────────────────────────────

let calls;
let handler;
beforeEach(() => {
  calls = [];
  handler = () => ({ rows: [], rowCount: 0 });
});
pool.query = async (text, params) => {
  calls.push({ text, params });
  return handler(text, params);
};

const fakeRes = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const run = async (body) => {
  const res = fakeRes();
  let error = null;
  await submitSmsFeedback({ user: { id: "user-1" }, body }, res, (e) => { error = e; });
  if (error) throw error;
  return res;
};

const finalValues = () => ({
  amount: 250,
  direction: "debit",
  counterparty: "Zepto",
  date: "2026-12-07T10:15:00.000Z",
  entryType: "expense",
  category: "Shopping",
});

const validBody = (over = {}) => ({
  sourceRef: "ref-abc123",
  sender: "VM-HDFCBK",
  sourceText: "Rs.250.00 debited from a/c XX1234 to ZEPTO on 07-12-26",
  parserOutput: { amount: 250, direction: "debit" },
  modelOutput: null,
  finalValues: finalValues(),
  outcome: "edited_in_review",
  parserVersion: "rules-3",
  modelVersion: null,
  ...over,
});

// ── parseFeedback ────────────────────────────────────────────────────────────

test("parseFeedback accepts a full valid body", () => {
  const res = parseFeedback(validBody());
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  assert.equal(res.data.outcome, "edited_in_review");
  assert.deepEqual(res.data.finalValues, finalValues());
});

test("parseFeedback requires finalValues unless the outcome is dismissed", () => {
  for (const outcome of ["confirmed_unchanged", "edited_in_review"]) {
    const res = parseFeedback(validBody({ outcome, finalValues: null }));
    assert.equal(res.ok, false, outcome);
    assert.ok(res.errors.some((e) => e.startsWith("finalValues")), res.errors.join());
    const missing = validBody({ outcome });
    delete missing.finalValues;
    assert.equal(parseFeedback(missing).ok, false, `${outcome} without the key`);
  }
});

test("parseFeedback accepts dismissed without finalValues and stores none", () => {
  const body = validBody({ outcome: "dismissed" });
  delete body.finalValues;
  const res = parseFeedback(body);
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  assert.equal(res.data.finalValues, null);

  // finalValues sent with dismissed is ignored: dismissed rows have NULL final_values.
  const withValues = parseFeedback(validBody({ outcome: "dismissed" }));
  assert.equal(withValues.ok, true);
  assert.equal(withValues.data.finalValues, null);
});

test("parseFeedback only allows the three client outcomes", () => {
  for (const outcome of ["edited_after_save", "deleted_after_save", "other", undefined]) {
    assert.equal(parseFeedback(validBody({ outcome })).ok, false, String(outcome));
  }
});

test("parseFeedback rejects bad field values", () => {
  assert.equal(parseFeedback(validBody({ sourceRef: "" })).ok, false);
  assert.equal(parseFeedback(validBody({ sourceRef: "x".repeat(129) })).ok, false);
  assert.equal(parseFeedback(validBody({ sourceText: "" })).ok, false);
  assert.equal(parseFeedback(validBody({ sourceText: "x".repeat(2001) })).ok, false);
  assert.equal(parseFeedback(validBody({ parserOutput: [1, 2] })).ok, false);
  assert.equal(parseFeedback(validBody({ modelOutput: "text" })).ok, false);
  assert.equal(parseFeedback(validBody({ finalValues: { ...finalValues(), amount: -1 } })).ok, false);
  assert.equal(parseFeedback(validBody({ finalValues: { ...finalValues(), amount: "250" } })).ok, false);
  assert.equal(parseFeedback(validBody({ finalValues: { ...finalValues(), direction: "out" } })).ok, false);
  assert.equal(parseFeedback(validBody({ finalValues: { ...finalValues(), date: "yesterday" } })).ok, false);
  assert.equal(parseFeedback(validBody({ finalValues: { ...finalValues(), entryType: "" } })).ok, false);
  assert.equal(parseFeedback(null).ok, false);
});

test("parseFeedback defaults the optional nullable fields to null", () => {
  const res = parseFeedback({
    sourceRef: "r1",
    sourceText: "Rs 10 debited",
    outcome: "dismissed",
  });
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  assert.equal(res.data.sender, null);
  assert.equal(res.data.parserOutput, null);
  assert.equal(res.data.modelOutput, null);
  assert.equal(res.data.parserVersion, null);
  assert.equal(res.data.modelVersion, null);
});

// ── expenseToFinalValues ─────────────────────────────────────────────────────

test("expenseToFinalValues maps an expense row to the FinalValues shape", () => {
  assert.deepEqual(
    expenseToFinalValues({
      amount: "250.00",
      entry_type: "expense",
      paid_to: null,
      title: "Paid to ZEPTO",
      payment_date: new Date("2026-12-07T10:15:00.000Z"),
      category: "Shopping",
    }),
    {
      amount: 250,
      direction: "debit",
      counterparty: "ZEPTO",
      date: "2026-12-07T10:15:00.000Z",
      entryType: "expense",
      category: "Shopping",
    },
  );
  const income = expenseToFinalValues({
    amount: "10.5",
    entry_type: "income",
    paid_to: null,
    title: "Credit to SBI XX1234",
    payment_date: new Date("2026-12-01T00:00:00.000Z"),
    category: null,
  });
  assert.equal(income.direction, "credit");
  assert.equal(income.counterparty, null);
  assert.equal(expenseToFinalValues({ entry_type: "paid_to_person", paid_to: "Tanvi", amount: "1", payment_date: new Date() }).counterparty, "Tanvi");
});

// ── POST /api/sms/feedback ───────────────────────────────────────────────────

test("POST /feedback returns 400 with the error list on invalid input and writes nothing", async () => {
  const res = await run(validBody({ outcome: "edited_after_save" }));
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "Invalid payload");
  assert.ok(Array.isArray(res.body.errors) && res.body.errors.length > 0);
  assert.equal(calls.length, 0);
});

test("POST /feedback inserts with parameterized SQL and returns 201", async () => {
  handler = () => ({ rows: [{ id: 7, outcome: "edited_in_review" }], rowCount: 1 });
  const res = await run(validBody());
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, { feedback: { id: 7, outcome: "edited_in_review" } });

  assert.equal(calls.length, 1);
  const { text, params } = calls[0];
  assert.match(text, /INSERT INTO sms_feedback/);
  assert.match(text, /ON CONFLICT \(user_id, source_ref, outcome\) DO NOTHING/);
  assert.ok(!text.includes("ref-abc123") && !text.includes("ZEPTO"), "values must not be interpolated");
  assert.equal(params[0], "user-1");
  assert.ok(params.includes("ref-abc123"));
  assert.ok(params.includes("edited_in_review"));
  assert.ok(params.includes(JSON.stringify(finalValues())));
  assert.ok(params.includes(JSON.stringify({ amount: 250, direction: "debit" })));
});

test("POST /feedback dismissed without finalValues returns 201 with NULL final_values", async () => {
  handler = () => ({ rows: [{ id: 8, outcome: "dismissed" }], rowCount: 1 });
  const body = validBody({ outcome: "dismissed" });
  delete body.finalValues;
  const res = await run(body);
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, { feedback: { id: 8, outcome: "dismissed" } });
  assert.ok(!calls[0].params.includes(JSON.stringify(finalValues())));
});

test("POST /feedback returns 200 duplicate when the row already exists", async () => {
  handler = () => ({ rows: [], rowCount: 0 });
  const res = await run(validBody());
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { feedback: null, duplicate: true });
});
