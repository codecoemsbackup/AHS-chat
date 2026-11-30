import { Pool } from "pg";

const auditDatabaseUrl = process.env.AUDIT_DATABASE_URL?.trim();
const mainDatabaseUrl = process.env.DATABASE_URL?.trim();

function pointsToSameDatabase(first: string | undefined, second: string | undefined) {
  if (!first || !second) return false;
  try {
    const firstUrl = new URL(first);
    const secondUrl = new URL(second);
    const firstProtocol = firstUrl.protocol.replace(/^postgresql:$/, "postgres:");
    const secondProtocol = secondUrl.protocol.replace(/^postgresql:$/, "postgres:");
    const firstPort = firstUrl.port || "5432";
    const secondPort = secondUrl.port || "5432";
    return firstProtocol === secondProtocol &&
      firstUrl.hostname === secondUrl.hostname &&
      firstPort === secondPort &&
      firstUrl.pathname === secondUrl.pathname;
  } catch {
    return first === second;
  }
}

export const isSeparateAuditDatabase =
  Boolean(auditDatabaseUrl) && !pointsToSameDatabase(auditDatabaseUrl, mainDatabaseUrl);

if (!isSeparateAuditDatabase) {
  console.warn(
    "AUDIT_DATABASE_URL is not set to a separate database; audit logs are using DATABASE_URL.",
  );
}

export const auditPool = new Pool({
  connectionString: isSeparateAuditDatabase ? auditDatabaseUrl : mainDatabaseUrl,
  ssl: { rejectUnauthorized: false },
});
