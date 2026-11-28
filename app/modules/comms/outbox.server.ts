import type { PrismaClient } from "@prisma/client";

type OutboxDb = Pick<PrismaClient, "dispatchTask">;

function isUniqueConstraintViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002";
}

/** One dispatch task per (appointment, kind) — the dedupeKey's unique constraint makes queuing
 * idempotent, so calling this again for the same event (e.g. a retried webhook) is a safe no-op. */
export async function queueAppointmentNotification(
  db: OutboxDb, workspaceId: string, appointmentId: string, kind: "CONFIRMATION" | "CANCELLATION" | "REMINDER",
  referenceTime: Date, offsetMin = 0,
) {
  const runAt = new Date(referenceTime.getTime() - offsetMin * 60_000);
  try {
    return await db.dispatchTask.create({
      data: {
        workspaceId, appointmentId, kind, dedupeKey: `${appointmentId}:${kind}`,
        expectedStartAt: referenceTime, runAt,
      },
    });
  } catch (error) {
    if (!isUniqueConstraintViolation(error)) throw error;
    return null;
  }
}
