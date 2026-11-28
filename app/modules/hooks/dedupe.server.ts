import type { PrismaClient } from "@prisma/client";

type DedupeDb = PrismaClient;

function isUniqueConstraintViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002";
}

/** Idempotency for webhook delivery: the DB's unique (workspaceId, externalId) constraint is the
 * real guarantee — this just turns that race into a clean "already processed" result instead of
 * an unhandled error, so a redelivered webhook is a safe no-op rather than double-processing. */
export async function recordInboundEvent(
  db: DedupeDb, workspaceId: string, topic: string, externalId: string, payload: unknown,
): Promise<{ isNew: boolean; id: string }> {
  try {
    const event = await db.inboundEvent.create({ data: { workspaceId, topic, externalId, payload: payload as object } });
    return { isNew: true, id: event.id };
  } catch (error) {
    if (!isUniqueConstraintViolation(error)) throw error;
    const existing = await db.inboundEvent.findFirst({ where: { workspaceId, externalId } });
    if (!existing) throw error;
    return { isNew: false, id: existing.id };
  }
}
