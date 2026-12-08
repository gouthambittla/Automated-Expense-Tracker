import { test } from "node:test";
import assert from "node:assert/strict";

import {
  getRetentionCutoff,
  isWithinRetentionWindow,
  maybePruneExpiredData,
  pruneExpiredData,
  resetRetentionThrottle,
} from "../src/services/expenseRetention.js";

test("getRetentionCutoff subtracts 6 months and clamps end-of-month dates", () => {
  const dec = new Date("2026-12-08T12:00:00.000Z");
  assert.equal(getRetentionCutoff(dec).toISOString(), "2026-06-08T12:00:00.000Z");

  const aug31 = new Date("2026-08-31T10:00:00.000Z");
  assert.equal(getRetentionCutoff(aug31).toISOString(), "2026-02-28T10:00:00.000Z");
});

test("isWithinRetentionWindow accepts dates within 6 months and rejects older or invalid dates", () => {
  const now = new Date("2026-12-08T12:00:00.000Z");
  assert.equal(isWithinRetentionWindow("2026-12-08", now), true);
  assert.equal(isWithinRetentionWindow("2026-07-01T00:00:00.000Z", now), true);
  assert.equal(isWithinRetentionWindow("2026-06-08T12:00:00.000Z", now), true);
  assert.equal(isWithinRetentionWindow("2026-06-07T23:59:59.000Z", now), false);
  assert.equal(isWithinRetentionWindow("2025-12-01", now), false);
  assert.equal(isWithinRetentionWindow("not-a-date", now), false);
});

test("pruneExpiredData deletes both expenses and sms_feedback older than cutoff", async () => {
  const calls = [];
  const fakeDb = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rowCount: calls.length === 1 ? 4 : 2 };
    },
  };
  const now = new Date("2026-12-08T12:00:00.000Z");
  const res = await pruneExpiredData(fakeDb, now);

  assert.equal(res.deletedExpenses, 4);
  assert.equal(res.deletedFeedback, 2);
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /DELETE FROM expenses WHERE payment_date < \$1/);
  assert.match(calls[1].sql, /DELETE FROM sms_feedback WHERE created_at < \$1/);
  assert.deepEqual(calls[0].params, ["2026-06-08T12:00:00.000Z"]);
});

test("maybePruneExpiredData throttles repeated runs within an hour", async () => {
  resetRetentionThrottle();
  let queries = 0;
  const fakeDb = {
    async query() {
      queries += 1;
      return { rowCount: 0 };
    },
  };
  const t0 = new Date("2026-12-08T12:00:00.000Z");
  const t1 = new Date("2026-12-08T12:30:00.000Z");
  const t2 = new Date("2026-12-08T13:01:00.000Z");

  await maybePruneExpiredData(fakeDb, t0);
  assert.equal(queries, 2);

  const skipped = await maybePruneExpiredData(fakeDb, t1);
  assert.equal(skipped, null);
  assert.equal(queries, 2);

  await maybePruneExpiredData(fakeDb, t2);
  assert.equal(queries, 4);
});
