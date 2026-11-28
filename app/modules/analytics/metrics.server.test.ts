import { describe, expect, it, vi } from "vitest";
import { computeDailyMetrics } from "./metrics.server";

function fakeDb(appointments: Record<string, unknown>[], offerings: Record<string, unknown>[] = []) {
  return {
    appointment: {
      findMany: vi.fn(async () => appointments),
    },
    offering: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => offerings.find((o) => o.id === where.id) ?? null),
    },
  };
}

const dayStart = new Date("2027-03-01T00:00:00.000Z");
const dayEnd = new Date("2027-03-02T00:00:00.000Z");

describe("computeDailyMetrics", () => {
  it("counts confirmed, cancelled, and no-show appointments separately", async () => {
    const db = fakeDb([
      { id: "a1", status: "CONFIRMED", offeringId: "o1", paidCents: 1000, startAt: dayStart },
      { id: "a2", status: "CANCELLED", offeringId: "o1", paidCents: 0, startAt: dayStart },
      { id: "a3", status: "COMPLETED", offeringId: "o1", paidCents: 1500, startAt: dayStart },
      { id: "a4", status: "NO_SHOW", offeringId: "o1", paidCents: 0, startAt: dayStart },
    ]);

    const metrics = await computeDailyMetrics(db as never, dayStart, dayEnd);

    expect(metrics.totalAppointments).toBe(4);
    expect(metrics.confirmedCount).toBe(2); // CONFIRMED + COMPLETED both count as honored
    expect(metrics.cancelledCount).toBe(1);
    expect(metrics.noShowCount).toBe(1);
  });

  it("sums revenue only from paid amounts, ignoring cancelled bookings", async () => {
    const db = fakeDb([
      { id: "a1", status: "CONFIRMED", offeringId: "o1", paidCents: 1000, startAt: dayStart },
      { id: "a2", status: "CANCELLED", offeringId: "o1", paidCents: 500, startAt: dayStart },
    ]);

    const metrics = await computeDailyMetrics(db as never, dayStart, dayEnd);

    expect(metrics.revenueCents).toBe(1000);
  });

  it("identifies the offering with the most appointments", async () => {
    const db = fakeDb(
      [
        { id: "a1", status: "CONFIRMED", offeringId: "o1", paidCents: 0, startAt: dayStart },
        { id: "a2", status: "CONFIRMED", offeringId: "o2", paidCents: 0, startAt: dayStart },
        { id: "a3", status: "CONFIRMED", offeringId: "o2", paidCents: 0, startAt: dayStart },
      ],
      [{ id: "o2", title: "Manicure" }],
    );

    const metrics = await computeDailyMetrics(db as never, dayStart, dayEnd);

    expect(metrics.busiestOfferingId).toBe("o2");
    expect(metrics.busiestOfferingTitle).toBe("Manicure");
  });

  it("returns zeroed metrics for a day with no appointments", async () => {
    const db = fakeDb([]);
    const metrics = await computeDailyMetrics(db as never, dayStart, dayEnd);
    expect(metrics).toMatchObject({ totalAppointments: 0, confirmedCount: 0, cancelledCount: 0, noShowCount: 0, revenueCents: 0, busiestOfferingId: null });
  });
});
