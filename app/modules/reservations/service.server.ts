import type { Prisma, PrismaClient } from "@prisma/client";
import { runLockedTransaction } from "../../core/db/transaction.server";
import { directAppointmentInputSchema, type DirectAppointmentInput } from "./schema";

export class ReservationError extends Error {}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

async function assertSlotStillAvailable(tx: Prisma.TransactionClient, input: DirectAppointmentInput) {
  const offering = await tx.offering.findFirst({ where: { id: input.offeringId } });
  if (!offering) throw new ReservationError("Offering not found");

  const windowStart = new Date(input.startAt.getTime() - offering.bufferBefore * 60_000);
  const windowEnd = new Date(input.endAt.getTime() + offering.bufferAfter * 60_000);
  const searchFrom = new Date(windowStart.getTime() - 24 * 60 * 60_000);
  const searchTo = new Date(windowEnd.getTime() + 24 * 60 * 60_000);

  const existing = await tx.appointment.findMany({
    where: {
      professionalId: input.professionalId,
      status: { in: ["PENDING", "CONFIRMED"] },
      startAt: { gte: searchFrom, lte: searchTo },
    },
  });

  let occupiedQuantity = 0;
  for (const appointment of existing) {
    const otherOffering = await tx.offering.findFirst({ where: { id: appointment.offeringId } });
    const otherStart = new Date(appointment.startAt.getTime() - (otherOffering?.bufferBefore ?? 0) * 60_000).getTime();
    const otherEnd = new Date(appointment.endAt.getTime() + (otherOffering?.bufferAfter ?? 0) * 60_000).getTime();
    if (!overlaps(windowStart.getTime(), windowEnd.getTime(), otherStart, otherEnd)) continue;

    const sameOffering = appointment.offeringId === input.offeringId
      && appointment.startAt.getTime() === input.startAt.getTime() && appointment.endAt.getTime() === input.endAt.getTime();
    if (!sameOffering) throw new ReservationError("This slot is no longer available.");
    occupiedQuantity += appointment.quantity;
  }

  if (offering.capacity - occupiedQuantity < input.quantity) throw new ReservationError("This slot is no longer available.");
  return offering;
}

/** Race-safe: the advisory lock on (workspaceId, professionalId) serializes every concurrent
 * attempt to book this professional, so the capacity check above and the insert below are
 * effectively atomic — no two transactions can both pass the check for the same slot. */
export async function createAppointmentDirect(client: PrismaClient, workspaceId: string, input: DirectAppointmentInput) {
  const data = directAppointmentInputSchema.parse(input);
  return runLockedTransaction(client, workspaceId, async (tx) => {
    await assertSlotStillAvailable(tx, data);
    return tx.appointment.create({
      data: {
        workspaceId, offeringId: data.offeringId, professionalId: data.professionalId, siteId: data.siteId,
        startAt: data.startAt, endAt: data.endAt, quantity: data.quantity, status: "CONFIRMED",
        customerEmail: data.customerEmail, customerName: data.customerName ?? null,
        customerPhone: data.customerPhone ?? null, notes: data.notes ?? null,
        priceCents: 0, currency: "USD", source: "admin",
      },
    });
  }, [data.professionalId]);
}
