import crypto from "node:crypto";
import { query as defaultQuery } from "../config/db.js";

/** A device stays logged in this long after it last refreshed. */
export const REFRESH_TOKEN_DAYS = 90;

const defaultDb = { query: defaultQuery };

// The token is 256 random bits, so a plain SHA-256 is enough (no salt or bcrypt needed).
export const hashRefreshToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

/** Creates a refresh token for one device. Only its hash is stored. */
export async function issueRefreshToken(userId, db = defaultDb) {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.query(
    `DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at <= NOW()`,
    [userId],
  );
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + make_interval(days => $3))`,
    [userId, hashRefreshToken(token), REFRESH_TOKEN_DAYS],
  );
  return token;
}

/**
 * Restarts the token's expiry and returns its user, or null if it is unknown, expired
 * or revoked. The token itself is not rotated: on a flaky mobile connection a lost
 * response would leave the app holding a dead token and log the user out.
 */
export async function useRefreshToken(token, db = defaultDb) {
  const result = await db.query(
    `UPDATE refresh_tokens rt
     SET expires_at = NOW() + make_interval(days => $2), last_used_at = NOW()
     FROM users u
     WHERE rt.token_hash = $1 AND rt.expires_at > NOW() AND u.id = rt.user_id
     RETURNING u.id, u.email`,
    [hashRefreshToken(token), REFRESH_TOKEN_DAYS],
  );
  return result.rows[0] ?? null;
}

/** Ends one device's session. Does nothing if the token is already gone. */
export async function revokeRefreshToken(token, db = defaultDb) {
  await db.query(`DELETE FROM refresh_tokens WHERE token_hash = $1`, [
    hashRefreshToken(token),
  ]);
}
