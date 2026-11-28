import type { PrismaClient } from "@prisma/client";
import { runLockedTransaction } from "../../core/db/transaction.server";
import { googleOAuthConfig } from "../calendar/config.server";
import { syncAppointmentToCalendar } from "../calendar/sync.server";
import { queueAppointmentNotification } from "../comms/outbox.server";
import { assertSlotCapacity, ReservationError } from "./capacity.server";
import { directAppointmentInputSchema, type DirectAppointmentInput } from "./schema";

export { ReservationError };

/** Race-safe: the advisory lock on (workspaceId, professionalId) serializes every concurrent
 * attempt to book this professional, so the capacity check and the insert below are effectively
 * atomic — no two transactions can both pass the check for the same slot. */
export async function createAppointmentDirect(client: PrismaClient, workspaceId: string, input: DirectAppointmentInput, now = new Date()) {
  const data = directAppointmentInputSchema.parse(input);
  const appointment = await runLockedTransaction(client, workspaceId, async (tx) => {
    await assertSlotCapacity(tx, data, now);
    const created = await tx.appointment.create({
      data: {
        workspaceId, offeringId: data.offeringId, professionalId: data.professionalId, siteId: data.siteId,
        startAt: data.startAt, endAt: data.endAt, quantity: data.quantity, status: "CONFIRMED",
        customerEmail: data.customerEmail, customerName: data.customerName ?? null,
        customerPhone: data.customerPhone ?? null, notes: data.notes ?? null,
        priceCents: 0, currency: "USD", source: "admin",
      },
    });
    await queueAppointmentNotification(tx, workspaceId, created.id, "CONFIRMATION", now);
    return created;
  }, [data.professionalId]);

  // Outside the lock: an external HTTP call has no business holding an advisory lock open, and
  // sync is best-effort anyway — it never throws, so it can't fail the booking either way.
  const { clientId, clientSecret } = googleOAuthConfig();
  await syncAppointmentToCalendar(client, workspaceId, appointment.id, clientId, clientSecret, now);
  return appointment;
}
