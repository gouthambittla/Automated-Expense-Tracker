import { test } from "node:test";
import assert from "node:assert/strict";

import {
  hashRefreshToken,
  issueRefreshToken,
  REFRESH_TOKEN_DAYS,
  revokeRefreshToken,
  useRefreshToken,
} from "../src/services/refreshTokens.js";

const fakeDb = (rows = []) => {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows };
    },
  };
};

test("issueRefreshToken stores only the hash and never the token", async () => {
  const db = fakeDb();
  const token = await issueRefreshToken("u1", db);
  assert.ok(token.length >= 43);

  const insert = db.calls.find((c) => c.sql.includes("INSERT"));
  assert.deepEqual(insert.params, ["u1", hashRefreshToken(token), REFRESH_TOKEN_DAYS]);
  assert.ok(!JSON.stringify(db.calls).includes(token));
});

test("issueRefreshToken returns a different token each time", async () => {
  assert.notEqual(
    await issueRefreshToken("u1", fakeDb()),
    await issueRefreshToken("u1", fakeDb()),
  );
});

test("useRefreshToken looks up by hash, checks expiry and returns the user", async () => {
  const db = fakeDb([{ id: "u1", email: "a@b.c" }]);
  assert.deepEqual(await useRefreshToken("tok", db), { id: "u1", email: "a@b.c" });
  assert.equal(db.calls[0].params[0], hashRefreshToken("tok"));
  assert.match(db.calls[0].sql, /expires_at > NOW\(\)/);
});

test("useRefreshToken returns null for an unknown or expired token", async () => {
  assert.equal(await useRefreshToken("nope", fakeDb([])), null);
});

test("revokeRefreshToken deletes by hash", async () => {
  const db = fakeDb();
  await revokeRefreshToken("tok", db);
  assert.match(db.calls[0].sql, /DELETE FROM refresh_tokens/);
  assert.deepEqual(db.calls[0].params, [hashRefreshToken("tok")]);
});
