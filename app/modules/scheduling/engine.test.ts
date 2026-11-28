import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { computeAvailability } from "./engine";
import type { ComputeAvailabilityInput, OfferingSpec, ScheduleRuleSpec } from "./types";

/** Finds the local calendar day where a zone's UTC offset changes — robust across years,
 * unlike hardcoding "the second Sunday of March" style assumptions. */
function findDstTransition(zone: string, year: number, direction: "spring" | "fall"): DateTime {
  let day = DateTime.fromObject({ year, month: 1, day: 1, hour: 12 }, { zone });
  let previousOffset = day.offset;
  for (let i = 0; i < 366; i++) {
    day = day.plus({ days: 1 });
    if (day.year > year) break;
    const offset = day.offset;
    if (direction === "spring" && offset > previousOffset) return day.startOf("day");
    if (direction === "fall" && offset < previousOffset) return day.startOf("day");
    previousOffset = offset;
  }
  throw new Error(`No ${direction} transition found for ${zone} in ${year}`);
}

function offering(overrides: Partial<OfferingSpec> = {}): OfferingSpec {
  return {
    durationMin: 60, slotIntervalMin: 60, bufferBeforeMin: 0, bufferAfterMin: 0,
    capacity: 1, minNoticeHours: 0, maxAdvanceDays: 365, ...overrides,
  };
}

function rule(weekday: number, startTime: string, endTime: string, timezone: string, professionalId?: string): ScheduleRuleSpec {
  return { weekday, startTime, endTime, timezone, professionalId };
}

function baseInput(overrides: Partial<ComputeAvailabilityInput> = {}): ComputeAvailabilityInput {
  return {
    offering: offering(),
    timezone: "UTC",
    rangeStart: DateTime.utc(2027, 1, 4),
    rangeEnd: DateTime.utc(2027, 1, 5),
    scheduleRules: [],
    closures: [],
    occupied: [],
    now: DateTime.utc(2027, 1, 1),
    ...overrides,
  };
}

describe("computeAvailability — DST correctness", () => {
  const zone = "America/New_York";

  it("keeps hourly slots untouched on a spring-forward day when the window doesn't span the gap", () => {
    const day = findDstTransition(zone, 2027, "spring");
    const result = computeAvailability(baseInput({
      timezone: zone,
      rangeStart: day,
      rangeEnd: day.plus({ days: 1 }),
      scheduleRules: [rule(day.weekday % 7, "09:00", "17:00", zone)],
    }));

    expect(result).toHaveLength(8);
    for (const slot of result) {
      expect(slot.startAt.setZone(zone).minute).toBe(0);
    }
    expect(result[0]!.startAt.setZone(zone).hour).toBe(9);
    expect(result.at(-1)!.startAt.setZone(zone).hour).toBe(16);
  });

  it("drops the nonexistent wall-clock hour inside a spring-forward gap, without silently shifting it", () => {
    const day = findDstTransition(zone, 2027, "spring");
    const result = computeAvailability(baseInput({
      timezone: zone,
      rangeStart: day,
      rangeEnd: day.plus({ days: 1 }),
      scheduleRules: [rule(day.weekday % 7, "01:00", "04:00", zone)],
    }));

    const localHours = result.map((slot) => slot.startAt.setZone(zone).hour).sort((a, b) => a - b);
    expect(localHours).toEqual([1, 3]);
  });

  it("produces two distinct bookable instants for the repeated hour on a fall-back day", () => {
    const day = findDstTransition(zone, 2027, "fall");
    const result = computeAvailability(baseInput({
      timezone: zone,
      rangeStart: day,
      rangeEnd: day.plus({ days: 1 }),
      scheduleRules: [rule(day.weekday % 7, "01:00", "02:00", zone)],
    }));

    expect(result).toHaveLength(2);
    expect(result[0]!.startAt.setZone(zone).hour).toBe(1);
    expect(result[1]!.startAt.setZone(zone).hour).toBe(1);
    const gapMs = result[1]!.startAt.toMillis() - result[0]!.startAt.toMillis();
    expect(gapMs).toBe(60 * 60 * 1000);
  });
});

describe("computeAvailability — overnight services", () => {
  it("expands a window that crosses midnight into slots spanning two calendar days", () => {
    const monday = DateTime.utc(2027, 1, 4); // a Monday
    const result = computeAvailability(baseInput({
      rangeStart: monday,
      rangeEnd: monday.plus({ days: 2 }),
      offering: offering({ durationMin: 120, slotIntervalMin: 120 }),
      scheduleRules: [rule(monday.weekday % 7, "22:00", "02:00", "UTC")],
    }));

    expect(result).toHaveLength(2);
    expect(result[0]!.startAt.toISO()).toBe(monday.set({ hour: 22 }).toISO());
    expect(result[0]!.endAt.toISO()).toBe(monday.plus({ days: 1 }).toISO());
    expect(result[1]!.startAt.toISO()).toBe(monday.plus({ days: 1 }).toISO());
    expect(result[1]!.endAt.toISO()).toBe(monday.plus({ days: 1, hours: 2 }).toISO());
  });
});

describe("computeAvailability — buffers", () => {
  it("rejects candidates whose own buffer overlaps another booking's buffered span, up to the exact boundary", () => {
    const monday = DateTime.utc(2027, 1, 4);
    const result = computeAvailability(baseInput({
      rangeStart: monday, rangeEnd: monday.plus({ days: 1 }),
      offering: offering({ durationMin: 60, slotIntervalMin: 15, bufferBeforeMin: 15, bufferAfterMin: 15 }),
      scheduleRules: [rule(monday.weekday % 7, "09:00", "13:00", "UTC")],
      occupied: [{ startAt: monday.set({ hour: 10 }), endAt: monday.set({ hour: 11 }), status: "CONFIRMED" }],
    }));

    const starts = result.map((slot) => slot.startAt.hour * 60 + slot.startAt.minute);
    expect(starts).not.toContain(11 * 60); // 11:00 — buffer overlap
    expect(starts).not.toContain(11 * 60 + 15); // 11:15 — touches the blocked span's edge
    expect(starts).toContain(11 * 60 + 30); // 11:30 — clear
  });
});

describe("computeAvailability — capacity", () => {
  const monday = DateTime.utc(2027, 1, 4);

  it("allows partial fill: remaining capacity reflects same-offering bookings in the identical slot", () => {
    const result = computeAvailability(baseInput({
      rangeStart: monday, rangeEnd: monday.plus({ days: 1 }),
      offering: offering({ id: "offering-1", capacity: 3 }),
      scheduleRules: [rule(monday.weekday % 7, "09:00", "12:00", "UTC")],
      occupied: [
        { startAt: monday.set({ hour: 9 }), endAt: monday.set({ hour: 10 }), status: "CONFIRMED", offeringId: "offering-1", quantity: 1 },
        { startAt: monday.set({ hour: 9 }), endAt: monday.set({ hour: 10 }), status: "CONFIRMED", offeringId: "offering-1", quantity: 1 },
      ],
      quantity: 1,
    }));

    const nineAm = result.find((slot) => slot.startAt.hour === 9);
    expect(nineAm?.remaining).toBe(1);
  });

  it("excludes a slot when the requested quantity exceeds remaining capacity", () => {
    const result = computeAvailability(baseInput({
      rangeStart: monday, rangeEnd: monday.plus({ days: 1 }),
      offering: offering({ id: "offering-1", capacity: 3 }),
      scheduleRules: [rule(monday.weekday % 7, "09:00", "12:00", "UTC")],
      occupied: [
        { startAt: monday.set({ hour: 9 }), endAt: monday.set({ hour: 10 }), status: "CONFIRMED", offeringId: "offering-1", quantity: 1 },
        { startAt: monday.set({ hour: 9 }), endAt: monday.set({ hour: 10 }), status: "CONFIRMED", offeringId: "offering-1", quantity: 1 },
      ],
      quantity: 2,
    }));

    expect(result.some((slot) => slot.startAt.hour === 9)).toBe(false);
    expect(result.some((slot) => slot.startAt.hour === 10)).toBe(true);
  });

  it("fully blocks a slot overlapped by a different offering's booking, regardless of capacity", () => {
    const result = computeAvailability(baseInput({
      rangeStart: monday, rangeEnd: monday.plus({ days: 1 }),
      offering: offering({ id: "offering-1", capacity: 3 }),
      scheduleRules: [rule(monday.weekday % 7, "09:00", "12:00", "UTC")],
      occupied: [{ startAt: monday.set({ hour: 9 }), endAt: monday.set({ hour: 10 }), status: "CONFIRMED", offeringId: "other-offering", quantity: 1 }],
    }));

    expect(result.some((slot) => slot.startAt.hour === 9)).toBe(false);
  });
});

describe("computeAvailability — notice and advance window boundaries", () => {
  const now = DateTime.utc(2027, 1, 1, 0, 0);

  it("includes a slot exactly at the minimum-notice boundary and excludes one minute before it", () => {
    const result = computeAvailability(baseInput({
      now, timezone: "UTC",
      rangeStart: now, rangeEnd: now.plus({ days: 1 }),
      offering: offering({ minNoticeHours: 2, slotIntervalMin: 1, durationMin: 1 }),
      scheduleRules: [rule(now.weekday % 7, "00:00", "23:59", "UTC")],
    }));

    const minutes = new Set(result.map((slot) => slot.startAt.toMillis()));
    expect(minutes.has(now.plus({ hours: 2 }).toMillis())).toBe(true);
    expect(minutes.has(now.plus({ hours: 2 }).minus({ minutes: 1 }).toMillis())).toBe(false);
  });

  it("includes a slot on the exact maximum-advance calendar day and excludes the day after", () => {
    const rangeStart = now;
    const rangeEnd = now.plus({ days: 40 });
    const result = computeAvailability(baseInput({
      now, timezone: "UTC", rangeStart, rangeEnd,
      offering: offering({ maxAdvanceDays: 30 }),
      scheduleRules: [rule(0, "09:00", "10:00", "UTC"), rule(1, "09:00", "10:00", "UTC"), rule(2, "09:00", "10:00", "UTC"),
        rule(3, "09:00", "10:00", "UTC"), rule(4, "09:00", "10:00", "UTC"), rule(5, "09:00", "10:00", "UTC"), rule(6, "09:00", "10:00", "UTC")],
    }));

    const latestAllowedDay = now.plus({ days: 30 }).toFormat("yyyy-MM-dd");
    const dayAfter = now.plus({ days: 31 }).toFormat("yyyy-MM-dd");
    const daysSeen = new Set(result.map((slot) => slot.startAt.toFormat("yyyy-MM-dd")));
    expect(daysSeen.has(latestAllowedDay)).toBe(true);
    expect(daysSeen.has(dayAfter)).toBe(false);
  });
});

describe("computeAvailability — per-professional rules", () => {
  const monday = DateTime.utc(2027, 1, 4);

  it("applies a professional-specific rule additively, on top of the general rule, without affecting other professionals", () => {
    const result = computeAvailability(baseInput({
      rangeStart: monday, rangeEnd: monday.plus({ days: 1 }),
      professionalIds: ["pro-a", "pro-b"],
      scheduleRules: [
        rule(monday.weekday % 7, "09:00", "12:00", "UTC"),
        rule(monday.weekday % 7, "13:00", "14:00", "UTC", "pro-a"),
      ],
    }));

    const hoursFor = (professionalId: string) => result
      .filter((slot) => slot.professionalId === professionalId)
      .map((slot) => slot.startAt.hour)
      .sort((a, b) => a - b);

    expect(hoursFor("pro-a")).toEqual([9, 10, 11, 13]);
    expect(hoursFor("pro-b")).toEqual([9, 10, 11]);
  });
});

describe("computeAvailability — UTC-absolute output", () => {
  it("returns instants that any viewer timezone can render correctly, independent of the rule's own timezone", () => {
    const londonMonday = DateTime.fromObject({ year: 2027, month: 1, day: 4 }, { zone: "Europe/London" });
    const result = computeAvailability(baseInput({
      timezone: "Europe/London",
      rangeStart: londonMonday, rangeEnd: londonMonday.plus({ days: 1 }),
      scheduleRules: [rule(londonMonday.weekday % 7, "09:00", "10:00", "Europe/London")],
    }));

    expect(result).toHaveLength(1);
    const slot = result[0]!;
    expect(slot.startAt.setZone("Europe/London").hour).toBe(9); // London GMT in January — UTC+0
    expect(slot.startAt.toUTC().hour).toBe(9);
    expect(slot.startAt.setZone("Asia/Tokyo").hour).toBe(18); // UTC+9
  });
});
