import type { PrismaClient } from "@prisma/client";

type AuditDb = Pick<PrismaClient, "auditEntry">;

/** Never throws — a logging failure must not break the page whose access it's recording. */
export async function logAccess(db: AuditDb, workspaceId: string, actor: string, action: string, recordCount: number): Promise<void> {
  await db.auditEntry.create({ data: { workspaceId, actor, action, recordCount } }).catch(() => {});
}
