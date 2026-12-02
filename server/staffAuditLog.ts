import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { auditPool, isSeparateAuditDatabase } from "./auditDb";
import { pool as mainPool } from "./db";

export type StaffAuditAction =
  | "message_deleted"
  | "reaction_added"
  | "reaction_removed"
  | "channel_created"
  | "channel_updated"
  | "channel_deleted"
  | "admin_permission_changed"
  | "owner_permission_changed"
  | "member_renamed"
  | "member_password_reset"
  | "member_banned"
  | "member_unbanned"
  | "poll_created"
  | "admin_message_posted"
  | "group_created"
  | "group_member_added"
  | "group_member_removed"
  | "group_updated"
  | "group_avatar_updated"
  | "group_deleted"
  | "site_announcement_published"
  | "site_announcement_cleared";

export type StaffAuditLog = {
  id: string;
  timestamp: string;
  action: StaffAuditAction;
  actorName: string;
  actorId?: string;
  summary?: string;
  details?: string;
  targetId?: string;
  targetName?: string;
  channelId?: string;
  channelName?: string;
  messageId?: string;
  messageSenderName?: string;
  deletedSenderName?: string;
  deletedContent?: string;
  emoji?: string;
};

function getLegacyLogPaths() {
  const root = path.resolve(
    process.env.MESSAGE_ARCHIVE_DIR?.trim() || path.join(process.cwd(), "data"),
  );
  return [
    path.join(root, "logs.json"),
    path.join(root, "staff-audit-logs.jsonl"),
  ];
}

function isAuditRecord(value: unknown): value is StaffAuditLog {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<StaffAuditLog>;
  return typeof record.id === "string" &&
    typeof record.timestamp === "string" &&
    typeof record.action === "string" &&
    typeof record.actorName === "string";
}

async function readLegacyRecords(filePath: string): Promise<StaffAuditLog[]> {
  let contents: string;
  try {
    contents = await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  if (filePath.endsWith(".json")) {
    const records: unknown = JSON.parse(contents);
    if (!Array.isArray(records) || !records.every(isAuditRecord)) {
      throw new Error(`Audit log file has an invalid format: ${filePath}`);
    }
    return records;
  }

  return contents
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => {
      const record: unknown = JSON.parse(line);
      if (!isAuditRecord(record)) {
        throw new Error(`Audit log file contains an invalid record: ${filePath}`);
      }
      return record;
    });
}

export async function migrateStaffAuditLogsFromDisk(): Promise<void> {
  await auditPool.query(`CREATE TABLE IF NOT EXISTS staff_audit_logs (
    id varchar PRIMARY KEY,
    timestamp timestamptz NOT NULL,
    action varchar NOT NULL,
    payload jsonb NOT NULL
  )`);
  await auditPool.query(`CREATE INDEX IF NOT EXISTS staff_audit_logs_timestamp_idx
    ON staff_audit_logs (timestamp)`);
  await auditPool.query(`CREATE INDEX IF NOT EXISTS staff_audit_logs_action_timestamp_idx
    ON staff_audit_logs (action, timestamp)`);

  const primaryTable = await mainPool.query<{ table_name: string | null }>(
    "SELECT to_regclass('public.staff_audit_logs')::text AS table_name",
  );
  const hasPrimaryTable = Boolean(primaryTable.rows[0]?.table_name);
  const primaryRecords = hasPrimaryTable
    ? await mainPool.query<{
        id: string;
      timestamp: Date | string;
        action: string;
        payload: StaffAuditLog;
      }>("SELECT id, timestamp, action, payload FROM staff_audit_logs")
    : { rows: [] };

  const filePaths = getLegacyLogPaths();
  const records = new Map<string, StaffAuditLog>();
  for (const row of primaryRecords.rows) {
    records.set(row.id, {
      ...row.payload,
      id: row.id,
      timestamp: new Date(row.timestamp).toISOString(),
      action: row.action as StaffAuditAction,
    });
  }
  for (const filePath of filePaths) {
    for (const record of await readLegacyRecords(filePath)) {
      records.set(record.id, record);
    }
  }

  const importedRecords = Array.from(records.values());
  if (importedRecords.length) {
    const client = await auditPool.connect();
    try {
      await client.query("BEGIN");
      for (const record of importedRecords) {
        await client.query(
          `INSERT INTO staff_audit_logs (id, timestamp, action, payload)
           VALUES ($1, $2, $3, $4::jsonb)
           ON CONFLICT (id) DO NOTHING`,
          [
            record.id,
            new Date(record.timestamp),
            record.action,
            JSON.stringify(record),
          ],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  if (isSeparateAuditDatabase && hasPrimaryTable) {
    await mainPool.query("DROP TABLE staff_audit_logs");
  }

  for (const filePath of filePaths) {
    try {
      await unlink(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
}

export async function appendStaffAuditLog(
  event: Omit<StaffAuditLog, "id" | "timestamp">,
): Promise<StaffAuditLog> {
  const record: StaffAuditLog = {
    ...event,
    id: randomUUID(),
    timestamp: new Date().toISOString(),
  };
  await auditPool.query(
    `INSERT INTO staff_audit_logs (id, timestamp, action, payload)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [record.id, new Date(record.timestamp), record.action, JSON.stringify(record)],
  );
  return record;
}

export async function getStaffAuditLogs(): Promise<StaffAuditLog[]> {
  const result = await auditPool.query<{ payload: StaffAuditLog }>(
    "SELECT payload FROM staff_audit_logs ORDER BY timestamp DESC, id DESC",
  );
  return result.rows.map(({ payload }) => payload);
}
