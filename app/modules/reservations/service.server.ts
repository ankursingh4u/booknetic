import type { PrismaClient } from "@prisma/client";
import { runLockedTransaction } from "../../core/db/transaction.server";
import { queueAppointmentNotification } from "../comms/outbox.server";
import { assertSlotCapacity, ReservationError } from "./capacity.server";
import { directAppointmentInputSchema, type DirectAppointmentInput } from "./schema";

export { ReservationError };

/** Race-safe: the advisory lock on (workspaceId, professionalId) serializes every concurrent
 * attempt to book this professional, so the capacity check and the insert below are effectively
 * atomic — no two transactions can both pass the check for the same slot. */
export async function createAppointmentDirect(client: PrismaClient, workspaceId: string, input: DirectAppointmentInput, now = new Date()) {
  const data = directAppointmentInputSchema.parse(input);
  return runLockedTransaction(client, workspaceId, async (tx) => {
    await assertSlotCapacity(tx, data, now);
    const appointment = await tx.appointment.create({
      data: {
        workspaceId, offeringId: data.offeringId, professionalId: data.professionalId, siteId: data.siteId,
        startAt: data.startAt, endAt: data.endAt, quantity: data.quantity, status: "CONFIRMED",
        customerEmail: data.customerEmail, customerName: data.customerName ?? null,
        customerPhone: data.customerPhone ?? null, notes: data.notes ?? null,
        priceCents: 0, currency: "USD", source: "admin",
      },
    });
    await queueAppointmentNotification(tx, workspaceId, appointment.id, "CONFIRMATION", now);
    return appointment;
  }, [data.professionalId]);
}
