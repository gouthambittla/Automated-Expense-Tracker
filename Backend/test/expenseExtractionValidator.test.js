import { test } from "node:test";
import assert from "node:assert/strict";

import { validateExtraction } from "../src/services/expenseExtractionValidator.js";

// Shape produced by normalizeExtraction() for a clean bank-debit SMS.
const validPayload = () => ({
  entryType: "expense",
  sourceType: "sms_ai",
  amount: 1250.5,
  currency: "INR",
  title: "Paid to swiggy",
  category: "Food",
  paidTo: null,
  paymentFor: null,
  paymentMethod: "UPI",
  paymentDate: "2024-03-12T00:00:00.000Z",
  notes: null,
  sourceText: "Your A/c XX1234 is debited for INR 1250.50 on 12-03-24 to SWIGGY.",
  aiConfidence: 0.95,
  aiRawJson: { AMOUNT: "1250.50", MERCHANT: "swiggy" },
  metadata: { modelVersion: "distilbert-sms-v1", inferenceMs: 30 },
  isUserVerified: false,
});

test("accepts a valid payload that has aiRawJson and metadata objects", () => {
  const result = validateExtraction(validPayload());

  assert.equal(result.valid, true, `unexpected errors: ${result.errors}`);
  assert.deepEqual(result.data.aiRawJson, { AMOUNT: "1250.50", MERCHANT: "swiggy" });
  assert.equal(result.data.metadata.modelVersion, "distilbert-sms-v1");
});

test("accepts a valid payload with null aiRawJson and metadata", () => {
  const result = validateExtraction({ ...validPayload(), aiRawJson: null, metadata: null });

  assert.equal(result.valid, true, `unexpected errors: ${result.errors}`);
});

test("reports field-level errors for an invalid payload", () => {
  const result = validateExtraction({ ...validPayload(), amount: -5, currency: "IN" });

  assert.equal(result.valid, false);
  assert.equal(result.data, null);
  assert.ok(
    result.errors.some((e) => e.startsWith("amount:")),
    `expected an amount error, got: ${JSON.stringify(result.errors)}`,
  );
  assert.ok(
    result.errors.some((e) => e.startsWith("currency:")),
    `expected a currency error, got: ${JSON.stringify(result.errors)}`,
  );
});

test("rejects a missing amount with a field-level error", () => {
  const result = validateExtraction({ ...validPayload(), amount: null });

  assert.equal(result.valid, false);
  assert.ok(
    result.errors.includes("amount: amount is required"),
    `expected "amount is required", got: ${JSON.stringify(result.errors)}`,
  );
});
