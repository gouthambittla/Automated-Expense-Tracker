import pg from "pg";
import { env } from "./env.js";

const { Pool } = pg;

const isLocalDb =
  env.databaseUrl.includes("localhost") ||
  env.databaseUrl.includes("127.0.0.1");

export const pool = new Pool({
  connectionString: env.databaseUrl,
  ...(env.nodeEnv === "production" && !isLocalDb
    ? { ssl: { rejectUnauthorized: false } }
    : {}),
});

export const query = (text, params) => {
  return pool.query(text, params);
};
