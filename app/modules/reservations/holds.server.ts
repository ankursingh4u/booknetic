import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { runLockedTransaction } from "../../core/db/transaction.server";
import { googleOAuthConfig } from "../calendar/config.server";
import { syncAppointmentToCalendar } from "../calendar/sync.server";
import { queueAppointmentNotification } from "../comms/outbox.server";
import { assertSlotCapacity, ReservationError } from "./capacity.server";

export { ReservationError };

export const holdInputSchema = z.object({
  offeringId: z.string().min(1),
  professionalId: z.string().min(1),
  siteId: z.string().min(1),
  startAt: z.date(),
  endAt: z.date(),
  quantity: z.coerce.number().int().min(1).default(1),
  priceCents: z.coerce.number().int().min(0),
  currency: z.string().length(3).default("USD"),
  idempotencyKey: z.string().min(1),
  holdMinutes: z.coerce.number().int().min(1).max(60).default(15),
}).refine((input) => input.endAt > input.startAt, "endAt must be after startAt");

export type HoldInput = z.input<typeof holdInputSchema>;

/** A checkout-in-progress placeholder. Counts toward capacity like a confirmed appointment
 * (via assertSlotCapacity) so two shoppers can't both reach checkout for the last seat. */
export async function createHold(client: PrismaClient, workspaceId: string, input: HoldInput, now = new Date()) {
  const data = holdInputSchema.parse(input);
  return runLockedTransaction(client, workspaceId, async (tx) => {
    const existing = await tx.hold.findFirst({ where: { idempotencyKey: data.idempotencyKey } });
    if (existing && existing.expiresAt > now) return existing;

    await assertSlotCapacity(tx, data, now, existing?.id);
    const expiresAt = new Date(now.getTime() + data.holdMinutes * 60_000);
    const create = {
      workspaceId, offeringId: data.offeringId, professionalId: data.professionalId, siteId: data.siteId,
      startAt: data.startAt, endAt: data.endAt, quantity: data.quantity, priceCents: data.priceCents,
      currency: data.currency, idempotencyKey: data.idempotencyKey, expiresAt,
    };
    return existing ? tx.hold.update({ where: { id: existing.id }, data: create }) : tx.hold.create({ data: create });
  }, [data.professionalId]);
}

export interface OrderReference {
  orderId: string;
  orderLineId: string;
  customerEmail: string;
  customerName?: string;
  paidCents: number;
}

/** Called from the orders-paid webhook, after HMAC verify + dedupe. Idempotent: a redelivered
 * webhook (or a hold already promoted by an earlier attempt) is a safe no-op, not a duplicate
 * appointment — found via the Appointment.holdId unique constraint. */
export async function promoteHoldToAppointment(client: PrismaClient, workspaceId: string, holdId: string, order: OrderReference, now = new Date()) {
  const hold = await client.hold.findFirst({ where: { id: holdId } });
  if (!hold) throw new ReservationError("Hold not found");

  const appointment = await runLockedTransaction(client, workspaceId, async (tx) => {
    const alreadyPromoted = await tx.appointment.findFirst({ where: { holdId } });
    if (alreadyPromoted) return alreadyPromoted;

    await assertSlotCapacity(tx, {
      offeringId: hold.offeringId, professionalId: hold.professionalId, startAt: hold.startAt, endAt: hold.endAt, quantity: hold.quantity,
    }, now, hold.id);

    const appointment = await tx.appointment.create({
      data: {
        workspaceId, offeringId: hold.offeringId, professionalId: hold.professionalId, siteId: hold.siteId,
        startAt: hold.startAt, endAt: hold.endAt, quantity: hold.quantity, status: "CONFIRMED",
        holdId: hold.id, orderId: order.orderId, orderLineId: order.orderLineId,
        customerEmail: order.customerEmail, customerName: order.customerName ?? null,
        priceCents: hold.priceCents, paidCents: order.paidCents, currency: hold.currency, source: "shopify",
      },
    });
    await queueAppointmentNotification(tx, workspaceId, appointment.id, "CONFIRMATION", now);
    return appointment;
  }, [hold.professionalId]);

  const { clientId, clientSecret } = googleOAuthConfig();
  await syncAppointmentToCalendar(client, workspaceId, appointment.id, clientId, clientSecret, now);
  return appointment;
}
