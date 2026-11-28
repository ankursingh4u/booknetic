import type { Prisma } from "@prisma/client";

export class ReservationError extends Error {}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

export interface SlotRequest {
  offeringId: string;
  professionalId: string;
  startAt: Date;
  endAt: Date;
  quantity: number;
}

/** Shared by direct bookings and holds: both must see the same occupied capacity — an active
 * (non-expired) hold blocks a slot just as firmly as a confirmed appointment does, since it
 * represents a customer mid-checkout. Call inside a lock-held transaction; `now` lets tests and
 * expiry checks stay deterministic. */
export async function assertSlotCapacity(
  tx: Prisma.TransactionClient, request: SlotRequest, now: Date, excludeHoldId?: string,
): Promise<void> {
  const offering = await tx.offering.findFirst({ where: { id: request.offeringId } });
  if (!offering) throw new ReservationError("Offering not found");

  const windowStart = new Date(request.startAt.getTime() - offering.bufferBefore * 60_000);
  const windowEnd = new Date(request.endAt.getTime() + offering.bufferAfter * 60_000);
  const searchFrom = new Date(windowStart.getTime() - 24 * 60 * 60_000);
  const searchTo = new Date(windowEnd.getTime() + 24 * 60 * 60_000);

  const [appointments, holds] = await Promise.all([
    tx.appointment.findMany({
      where: { professionalId: request.professionalId, status: { in: ["PENDING", "CONFIRMED"] }, startAt: { gte: searchFrom, lte: searchTo } },
    }),
    tx.hold.findMany({
      where: { professionalId: request.professionalId, expiresAt: { gt: now }, startAt: { gte: searchFrom, lte: searchTo } },
    }),
  ]);

  let occupiedQuantity = 0;
  const occupants = [
    ...appointments.map((a) => ({ offeringId: a.offeringId, startAt: a.startAt, endAt: a.endAt, quantity: a.quantity })),
    ...holds.filter((h) => h.id !== excludeHoldId).map((h) => ({ offeringId: h.offeringId, startAt: h.startAt, endAt: h.endAt, quantity: h.quantity })),
  ];

  for (const occupant of occupants) {
    const otherOffering = occupant.offeringId === request.offeringId ? offering : await tx.offering.findFirst({ where: { id: occupant.offeringId } });
    const otherStart = new Date(occupant.startAt.getTime() - (otherOffering?.bufferBefore ?? 0) * 60_000).getTime();
    const otherEnd = new Date(occupant.endAt.getTime() + (otherOffering?.bufferAfter ?? 0) * 60_000).getTime();
    if (!overlaps(windowStart.getTime(), windowEnd.getTime(), otherStart, otherEnd)) continue;

    const sameOffering = occupant.offeringId === request.offeringId
      && occupant.startAt.getTime() === request.startAt.getTime() && occupant.endAt.getTime() === request.endAt.getTime();
    if (!sameOffering) throw new ReservationError("This slot is no longer available.");
    occupiedQuantity += occupant.quantity;
  }

  if (offering.capacity - occupiedQuantity < request.quantity) throw new ReservationError("This slot is no longer available.");
}
