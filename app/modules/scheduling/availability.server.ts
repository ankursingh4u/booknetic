import type { PrismaClient } from "@prisma/client";
import { DateTime } from "luxon";
import { computeAvailability } from "./engine";
import type { ComputeAvailabilityInput } from "./types";

export class AvailabilityError extends Error {}

type AvailabilityDb = PrismaClient;

function toUtcDateTime(value: Date): DateTime {
  return DateTime.fromJSDate(value, { zone: "utc" });
}

export async function previewAvailability(
  db: AvailabilityDb,
  offeringId: string,
  rangeStart: DateTime,
  rangeEnd: DateTime,
  now: DateTime,
  workspaceTimezone: string,
  quantity = 1,
) {
  const offering = await db.offering.findFirst({
    where: { id: offeringId },
    include: { professionals: { select: { professionalId: true } } },
  });
  if (!offering) throw new AvailabilityError("Offering not found");

  const professionalIds = (offering.professionals as { professionalId: string }[]).map((link) => link.professionalId);

  const [rules, extraHours, closures, appointments] = await Promise.all([
    db.scheduleRule.findMany({ where: { OR: [{ professionalId: { in: professionalIds } }, { professionalId: null, offeringId }] } }),
    db.extraHours.findMany({ where: { professionalId: { in: professionalIds } } }),
    db.closure.findMany({ where: { OR: [{ professionalId: { in: professionalIds } }, { professionalId: null }] } }),
    db.appointment.findMany({ where: { offeringId, status: { in: ["PENDING", "CONFIRMED"] } } }),
  ]);

  const input: ComputeAvailabilityInput = {
    offering: {
      id: offering.id as string,
      durationMin: offering.durationMin as number,
      slotIntervalMin: offering.slotIntervalMin as number | null | undefined,
      bufferBeforeMin: offering.bufferBefore as number,
      bufferAfterMin: offering.bufferAfter as number,
      capacity: offering.capacity as number,
      minNoticeHours: offering.minNoticeHours as number,
      maxAdvanceDays: offering.maxAdvanceDays as number,
    },
    timezone: workspaceTimezone,
    rangeStart, rangeEnd, now, quantity,
    professionalIds,
    scheduleRules: rules.map((rule) => ({
      weekday: rule.weekday as number, startTime: rule.startTime as string, endTime: rule.endTime as string,
      timezone: rule.timezone as string, professionalId: (rule.professionalId as string | null) ?? undefined,
    })),
    extraHours: extraHours.map((extra) => ({
      startAt: toUtcDateTime(extra.startAt as Date), endAt: toUtcDateTime(extra.endAt as Date),
      timezone: extra.timezone as string, professionalId: (extra.professionalId as string | null) ?? undefined,
    })),
    closures: closures.map((closure) => ({
      startAt: toUtcDateTime(closure.startAt as Date), endAt: toUtcDateTime(closure.endAt as Date),
      professionalId: (closure.professionalId as string | null) ?? undefined,
    })),
    occupied: appointments.map((appointment) => ({
      startAt: toUtcDateTime(appointment.startAt as Date), endAt: toUtcDateTime(appointment.endAt as Date),
      professionalId: appointment.professionalId as string | undefined,
      status: appointment.status as "PENDING" | "CONFIRMED",
      offeringId: appointment.offeringId as string | undefined,
      quantity: appointment.quantity as number | undefined,
    })),
  };

  return computeAvailability(input);
}
