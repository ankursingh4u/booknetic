import type { PrismaClient } from "@prisma/client";
import type { EmailSender } from "./send.server";
import { renderTemplate } from "./send.server";

type DispatchDb = Pick<PrismaClient, "dispatchTask" | "appointment" | "offering" | "messageTemplate">;

export interface DispatchSummary {
  sent: number;
  failed: number;
  skipped: number;
}

/** Worker-style pass: picks up due, not-yet-completed dispatch tasks and sends them. Designed to
 * be called repeatedly (a cron tick or pg-boss job) — each task is independent and idempotent
 * via its own completedAt/attempts bookkeeping, so a crash mid-pass just means the next pass
 * picks up where this one left off. */
export async function processDueNotifications(db: DispatchDb, now: Date, send: EmailSender, limit = 50): Promise<DispatchSummary> {
  const tasks = await db.dispatchTask.findMany({
    where: { completedAt: null, attempts: { lt: 5 }, runAt: { lte: now } },
    orderBy: { runAt: "asc" }, take: limit,
  });

  const summary: DispatchSummary = { sent: 0, failed: 0, skipped: 0 };
  for (const task of tasks) {
    const appointment = await db.appointment.findUnique({ where: { id: task.appointmentId } });
    if (!appointment) { await db.dispatchTask.update({ where: { id: task.id }, data: { completedAt: now } }); summary.skipped++; continue; }

    const template = await db.messageTemplate.findFirst({
      where: { workspaceId: appointment.workspaceId, type: task.kind, channel: "email" },
    });
    if (!template || !template.enabled) {
      await db.dispatchTask.update({ where: { id: task.id }, data: { completedAt: now } });
      summary.skipped++;
      continue;
    }

    const offering = await db.offering.findFirst({ where: { id: appointment.offeringId } });
    const vars = {
      customerName: appointment.customerName ?? "there",
      offeringTitle: offering?.title ?? "your appointment",
      startAt: appointment.startAt.toISOString(),
    };

    try {
      await send(appointment.customerEmail, renderTemplate(template.subject ?? "", vars), renderTemplate(template.body, vars));
      await db.dispatchTask.update({ where: { id: task.id }, data: { completedAt: now } });
      summary.sent++;
    } catch (error) {
      await db.dispatchTask.update({ where: { id: task.id }, data: { attempts: task.attempts + 1, lastError: error instanceof Error ? error.message : String(error) } });
      summary.failed++;
    }
  }
  return summary;
}
