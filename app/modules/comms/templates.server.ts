import type { PrismaClient } from "@prisma/client";

export const DEFAULT_TEMPLATES = [
  {
    type: "CONFIRMATION", channel: "email", enabled: true, offsetMin: null,
    subject: "Your booking is confirmed",
    body: "Hi {{customerName}}, your appointment for {{offeringTitle}} is confirmed for {{startAt}}.",
  },
  {
    type: "CANCELLATION", channel: "email", enabled: true, offsetMin: null,
    subject: "Your booking was cancelled",
    body: "Hi {{customerName}}, your appointment for {{offeringTitle}} on {{startAt}} has been cancelled.",
  },
  {
    type: "REMINDER", channel: "email", enabled: true, offsetMin: 60 * 24,
    subject: "Reminder: your upcoming appointment",
    body: "Hi {{customerName}}, this is a reminder about your appointment for {{offeringTitle}} on {{startAt}}.",
  },
] as const;

/** Seeds one editable default per notification type so a new workspace has working
 * notifications on day one; the merchant edits these in place rather than starting blank. */
export async function ensureDefaultMessageTemplates(db: Pick<PrismaClient, "messageTemplate">, workspaceId: string) {
  if ((await db.messageTemplate.count()) > 0) return;
  await db.messageTemplate.createMany({
    data: DEFAULT_TEMPLATES.map((template) => ({ ...template, workspaceId })),
  });
}
