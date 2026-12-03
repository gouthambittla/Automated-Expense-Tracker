import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildExpenseUpdate,
  merchantKey,
  ruleCategoryFor,
} from "../src/services/expenseUpdates.js";

// ── merchantKey ───────────────────────────────────────────────────────────────

test("merchantKey normalizes the payee from paidTo or the title", () => {
  assert.equal(merchantKey({ paidTo: "  Zepto  " }), "zepto");
  assert.equal(merchantKey({ title: "Paid to SWIGGY" }), "swiggy");
  assert.equal(merchantKey({ title: "Received from RAHUL  K" }), "rahul k");
  assert.equal(merchantKey({ paid_to: "Tanvi" }), "tanvi");
});

test("merchantKey returns null when there is no payee to key on", () => {
  assert.equal(merchantKey({}), null);
  assert.equal(merchantKey({ title: "   " }), null);
  assert.equal(merchantKey({ title: "Debit from SBI XX1234" }), null);
});

// ── ruleCategoryFor ───────────────────────────────────────────────────────────

const rules = [{ match_key: "zepto", category: "Shopping" }];

test("ruleCategoryFor applies a saved rule to captured (non-manual) expenses", () => {
  assert.equal(ruleCategoryFor({ entryType: "expense", sourceType: "sms", title: "Paid to ZEPTO" }, rules), "Shopping");
});

test("ruleCategoryFor leaves manual entries, other payees and non-expenses alone", () => {
  assert.equal(ruleCategoryFor({ entryType: "expense", sourceType: "manual", title: "Paid to ZEPTO" }, rules), null);
  assert.equal(ruleCategoryFor({ entryType: "expense", sourceType: "sms", title: "Paid to SWIGGY" }, rules), null);
  assert.equal(ruleCategoryFor({ entryType: "income", sourceType: "sms", title: "Received from ZEPTO" }, rules), null);
});

// ── buildExpenseUpdate ────────────────────────────────────────────────────────

test("buildExpenseUpdate maps allowed fields to parameterized columns", () => {
  const res = buildExpenseUpdate({ category: "Food", amount: "120.50", title: "Lunch" });
  assert.equal(res.ok, true);
  assert.deepEqual(res.columns, ["category", "amount", "title"]);
  assert.deepEqual(res.values, ["Food", 120.5, "Lunch"]);
  assert.equal(res.rememberCategory, false);
});

test("buildExpenseUpdate accepts rememberCategory without treating it as a column", () => {
  const res = buildExpenseUpdate({ category: "Shopping", rememberCategory: true });
  assert.equal(res.ok, true);
  assert.deepEqual(res.columns, ["category"]);
  assert.equal(res.rememberCategory, true);
});

test("buildExpenseUpdate maps camelCase to snake_case columns", () => {
  const res = buildExpenseUpdate({ paymentDate: "2025-12-03", paidTo: "Tanvi", entryType: "paid_to_person", isUserVerified: true });
  assert.equal(res.ok, true);
  assert.deepEqual(res.columns, ["payment_date", "paid_to", "entry_type", "is_user_verified"]);
});

test("buildExpenseUpdate rejects unknown fields, bad values and empty updates", () => {
  assert.equal(buildExpenseUpdate({}).ok, false);
  assert.equal(buildExpenseUpdate({ rememberCategory: true }).ok, false);
  assert.equal(buildExpenseUpdate({ user_id: "someone-else" }).ok, false);
  assert.equal(buildExpenseUpdate({ amount: -1 }).ok, false);
  assert.equal(buildExpenseUpdate({ amount: "abc" }).ok, false);
  assert.equal(buildExpenseUpdate({ paymentDate: "not a date" }).ok, false);
  assert.equal(buildExpenseUpdate({ category: "" }).ok, false);
});

test("buildExpenseUpdate needs a category to remember one", () => {
  assert.equal(buildExpenseUpdate({ title: "x", rememberCategory: true }).ok, false);
});
