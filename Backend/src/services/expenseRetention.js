import { query as defaultQuery } from "../config/db.js";

export const RETENTION_MONTHS = 6;

const ONE_HOUR_MS = 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

let lastPrunedAt = 0;

/**
 * Returns the oldest Date allowed by the 6-month retention window.
 * Clamps day-of-month so e.g. Aug 31 -> Feb 28/29 instead of overflowing into March.
 */
export function getRetentionCutoff(now = new Date()) {
  const d = new Date(now.getTime());
  const targetDay = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - RETENTION_MONTHS);
  const lastDay = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(targetDay, lastDay));
  return d;
}

/** True when `dateValue` parses to a valid timestamp within the last 6 months. */
export function isWithinRetentionWindow(dateValue, now = new Date()) {
  if (!dateValue) return false;
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.getTime() >= getRetentionCutoff(now).getTime();
}

/**
 * Deletes expenses and sms_feedback rows older than the 6-month retention cutoff.
 */
export async function pruneExpiredData(
  db = { query: defaultQuery },
  now = new Date(),
) {
  const cutoff = getRetentionCutoff(now);
  const expRes = await db.query(
    `DELETE FROM expenses WHERE payment_date < $1`,
    [cutoff.toISOString()],
  );
  const fbRes = await db.query(
    `DELETE FROM sms_feedback WHERE created_at < $1`,
    [cutoff.toISOString()],
  );
  lastPrunedAt = now.getTime();
  return {
    cutoff,
    deletedExpenses: expRes?.rowCount ?? 0,
    deletedFeedback: fbRes?.rowCount ?? 0,
  };
}

/** Runs retention pruning at most once per hour on incoming read traffic. */
export async function maybePruneExpiredData(
  db = { query: defaultQuery },
  now = new Date(),
) {
  if (now.getTime() - lastPrunedAt < ONE_HOUR_MS) return null;
  return pruneExpiredData(db, now);
}

/** Resets the throttle timestamp (for tests). */
export function resetRetentionThrottle() {
  lastPrunedAt = 0;
}

/**
 * Runs cleanup at server startup and repeats daily without blocking process exit.
 */
export function scheduleRetentionCleanup({
  intervalMs = ONE_DAY_MS,
  logger = console,
} = {}) {
  const run = async () => {
    try {
      const res = await pruneExpiredData();
      if (res.deletedExpenses > 0 || res.deletedFeedback > 0) {
        logger.log(
          `Retention cleanup removed ${res.deletedExpenses} expenses and ${res.deletedFeedback} feedback rows older than 6 months`,
        );
      }
    } catch (err) {
      logger.error("Retention cleanup failed:", err?.message || err);
    }
  };

  run();
  const timer = setInterval(run, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  return timer;
}
