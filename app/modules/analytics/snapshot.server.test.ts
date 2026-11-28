import { describe, expect, it, vi } from "vitest";
import { buildHighlights, recordDailySnapshot } from "./snapshot.server";
import type { DailyMetrics } from "./metrics.server";

const baseMetrics: DailyMetrics = {
  totalAppointments: 5, confirmedCount: 3, cancelledCount: 1, noShowCount: 1,
  revenueCents: 12345, busiestOfferingId: "o1", busiestOfferingTitle: "Haircut",
};

describe("buildHighlights", () => {
  it("summarizes confirmed count, revenue, and the busiest offering", () => {
    const highlights = buildHighlights(baseMetrics);
    expect(highlights.some((h) => h.includes("3"))).toBe(true);
    expect(highlights.some((h) => h.includes("123.45"))).toBe(true);
    expect(highlights.some((h) => h.includes("Haircut"))).toBe(true);
  });

  it("mentions cancellations only when there were any", () => {
    const withCancellations = buildHighlights(baseMetrics);
    const withoutCancellations = buildHighlights({ ...baseMetrics, cancelledCount: 0 });
    expect(withCancellations.some((h) => h.toLowerCase().includes("cancel"))).toBe(true);
    expect(withoutCancellations.some((h) => h.toLowerCase().includes("cancel"))).toBe(false);
  });

  it("produces a quiet-day message when nothing happened", () => {
    const highlights = buildHighlights({ totalAppointments: 0, confirmedCount: 0, cancelledCount: 0, noShowCount: 0, revenueCents: 0, busiestOfferingId: null, busiestOfferingTitle: null });
    expect(highlights).toHaveLength(1);
  });
});

describe("recordDailySnapshot", () => {
  it("upserts a snapshot keyed by workspace and date", async () => {
    const upsert = vi.fn(async ({ create }: { create: Record<string, unknown> }) => ({ id: "snap-1", ...create }));
    const db = { analyticsSnapshot: { upsert } };
    const forDate = new Date("2027-03-01T00:00:00.000Z");

    await recordDailySnapshot(db as never, "workspace-1", forDate, baseMetrics);

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { workspaceId_forDate: { workspaceId: "workspace-1", forDate } },
    }));
  });
});
