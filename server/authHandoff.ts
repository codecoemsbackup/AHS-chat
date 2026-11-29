import { createHash, randomBytes } from "crypto";
import { pool } from "./db";

const HANDOFF_TTL_MS = 60_000;

export async function ensureAuthHandoffSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_handoffs (
      token_hash char(64) PRIMARY KEY,
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at timestamptz NOT NULL
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS auth_handoffs_expiration_idx
    ON auth_handoffs (expires_at)
  `);
}

export async function createAuthHandoff(userId: string) {
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS);
  await pool.query("DELETE FROM auth_handoffs WHERE expires_at <= now()");
  await pool.query(
    "INSERT INTO auth_handoffs (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
    [tokenHash, userId, expiresAt],
  );
  return token;
}

export async function consumeAuthHandoff(token: string) {
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const result = await pool.query<{ user_id: string }>(
    `DELETE FROM auth_handoffs
     WHERE token_hash = $1 AND expires_at > now()
     RETURNING user_id`,
    [tokenHash],
  );
  return result.rows[0]?.user_id;
}
