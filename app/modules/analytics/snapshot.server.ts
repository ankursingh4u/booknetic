import type { PrismaClient } from "@prisma/client";
import type { DailyMetrics } from "./metrics.server";

type SnapshotDb = Pick<PrismaClient, "analyticsSnapshot">;

export function buildHighlights(metrics: DailyMetrics): string[] {
  if (metrics.totalAppointments === 0) return ["No activity today."];

  const highlights: string[] = [
    `${metrics.confirmedCount} appointment${metrics.confirmedCount === 1 ? "" : "s"} confirmed`,
    `$${(metrics.revenueCents / 100).toFixed(2)} in revenue`,
  ];
  if (metrics.busiestOfferingTitle) highlights.push(`${metrics.busiestOfferingTitle} was the most booked offering`);
  if (metrics.cancelledCount > 0) highlights.push(`${metrics.cancelledCount} cancellation${metrics.cancelledCount === 1 ? "" : "s"}`);
  if (metrics.noShowCount > 0) highlights.push(`${metrics.noShowCount} no-show${metrics.noShowCount === 1 ? "" : "s"}`);
  return highlights;
}

/** Deterministic, not AI-generated — a from-scratch build doesn't carry BookNest's optional
 * Claude-assisted summary, so this is a plain rollup of the day's numbers. */
export async function recordDailySnapshot(db: SnapshotDb, workspaceId: string, forDate: Date, metrics: DailyMetrics) {
  const highlights = buildHighlights(metrics);
  return db.analyticsSnapshot.upsert({
    where: { workspaceId_forDate: { workspaceId, forDate } },
    create: { workspaceId, forDate, highlights, model: "deterministic" },
    update: { highlights, model: "deterministic" },
  });
}
