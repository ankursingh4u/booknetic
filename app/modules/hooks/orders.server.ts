import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { runLockedTransaction } from "../../core/db/transaction.server";
import { cancelAppointment } from "../reservations/cancel.server";
import { promoteHoldToAppointment, ReservationError } from "../reservations/holds.server";

export const HOLD_LINE_PROPERTY = "_Booknetic Hold";

const lineItemSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(String),
  price: z.union([z.string(), z.number()]).optional(),
  properties: z.array(z.object({ name: z.string(), value: z.string().nullable() })).default([]),
});

const orderWebhookSchema = z.object({
  id: z.union([z.number(), z.string()]).transform(String),
  financial_status: z.string().optional(),
  email: z.string().optional().nullable(),
  contact_email: z.string().optional().nullable(),
  customer: z.object({ first_name: z.string().optional().nullable(), last_name: z.string().optional().nullable() }).optional().nullable(),
  line_items: z.array(lineItemSchema).default([]),
});

function holdIdFor(line: z.infer<typeof lineItemSchema>): string | undefined {
  return line.properties.find((property) => property.name === HOLD_LINE_PROPERTY)?.value ?? undefined;
}

async function markHoldNeedsReview(client: PrismaClient, workspaceId: string, holdId: string, orderId: string, lineId: string, customerEmail: string, paidCents: number) {
  const hold = await client.hold.findFirst({ where: { id: holdId } });
  if (!hold) return undefined;
  return runLockedTransaction(client, workspaceId, async (tx) => {
    const existing = await tx.appointment.findFirst({ where: { holdId } });
    if (existing) return existing;
    return tx.appointment.create({
      data: {
        workspaceId, offeringId: hold.offeringId, professionalId: hold.professionalId, siteId: hold.siteId,
        startAt: hold.startAt, endAt: hold.endAt, quantity: hold.quantity, status: "NEEDS_REVIEW",
        holdId: hold.id, orderId, orderLineId: lineId, customerEmail, priceCents: hold.priceCents,
        paidCents, currency: hold.currency, source: "shopify",
        notes: "Paid order needs review: the held slot was no longer available when payment completed.",
      },
    });
  }, [hold.professionalId]);
}

/** Verified + deduped by the caller (app/routes/webhooks.ts) before this runs. A paid line
 * carrying a hold id is promoted to a confirmed appointment; if the slot evaporated in the
 * meantime the paid order is never silently dropped — it becomes a NEEDS_REVIEW appointment
 * instead, so a merchant can reconcile it by hand. */
export async function processPaidOrder(client: PrismaClient, workspaceId: string, payload: unknown) {
  const order = orderWebhookSchema.parse(payload);
  if (order.financial_status !== "paid") return;
  const customerEmail = order.contact_email || order.email || "";
  const customerName = [order.customer?.first_name, order.customer?.last_name].filter(Boolean).join(" ") || undefined;

  for (const line of order.line_items) {
    const holdId = holdIdFor(line);
    if (!holdId) continue;
    const paidCents = Math.round(Number(line.price ?? 0) * 100) || 0;
    try {
      await promoteHoldToAppointment(client, workspaceId, holdId, { orderId: order.id, orderLineId: line.id, customerEmail, customerName, paidCents });
    } catch (error) {
      if (!(error instanceof ReservationError)) throw error;
      await markHoldNeedsReview(client, workspaceId, holdId, order.id, line.id, customerEmail, paidCents);
    }
  }
}

/** Cancelling the order cancels whatever appointment(s) it produced — removing occupancy can't
 * itself race, so this isn't routed through the booking-creation lock. */
export async function processOrderCancellation(client: PrismaClient, workspaceId: string, payload: unknown, now = new Date()) {
  const { id } = z.object({ id: z.union([z.number(), z.string()]).transform(String) }).parse(payload);
  const matching = await client.appointment.findMany({
    where: { workspaceId, orderId: id, status: { in: ["PENDING", "CONFIRMED", "NEEDS_REVIEW"] } },
    select: { id: true },
  });
  for (const appointment of matching) await cancelAppointment(client, workspaceId, appointment.id, now);
}

/** app/uninstalled: revoke the stored access token immediately; keep the workspace row (and its
 * history) for the retention window described in /privacy. */
export async function processAppUninstalled(client: PrismaClient, workspaceId: string, now: Date) {
  await client.workspace.update({ where: { id: workspaceId }, data: { accessToken: "", uninstalledAt: now } });
}
