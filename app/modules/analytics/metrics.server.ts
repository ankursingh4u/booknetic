import type { PrismaClient } from "@prisma/client";

type MetricsDb = Pick<PrismaClient, "appointment" | "offering">;

export interface DailyMetrics {
  totalAppointments: number;
  confirmedCount: number;
  cancelledCount: number;
  noShowCount: number;
  revenueCents: number;
  busiestOfferingId: string | null;
  busiestOfferingTitle: string | null;
}

const HONORED_STATUSES = new Set(["CONFIRMED", "COMPLETED"]);

export async function computeDailyMetrics(db: MetricsDb, dayStart: Date, dayEnd: Date): Promise<DailyMetrics> {
  const appointments = await db.appointment.findMany({ where: { startAt: { gte: dayStart, lt: dayEnd } } });

  const countsByOffering = new Map<string, number>();
  let confirmedCount = 0, cancelledCount = 0, noShowCount = 0, revenueCents = 0;

  for (const appointment of appointments) {
    const status = appointment.status as string;
    if (HONORED_STATUSES.has(status)) {
      confirmedCount++;
      revenueCents += appointment.paidCents;
      countsByOffering.set(appointment.offeringId, (countsByOffering.get(appointment.offeringId) ?? 0) + 1);
    } else if (status === "CANCELLED") cancelledCount++;
    else if (status === "NO_SHOW") noShowCount++;
  }

  let busiestOfferingId: string | null = null;
  let busiestCount = 0;
  for (const [offeringId, count] of countsByOffering) {
    if (count > busiestCount) { busiestCount = count; busiestOfferingId = offeringId; }
  }
  const busiestOffering = busiestOfferingId ? await db.offering.findFirst({ where: { id: busiestOfferingId } }) : null;

  return {
    totalAppointments: appointments.length,
    confirmedCount, cancelledCount, noShowCount, revenueCents,
    busiestOfferingId,
    busiestOfferingTitle: busiestOffering?.title ?? null,
  };
}
