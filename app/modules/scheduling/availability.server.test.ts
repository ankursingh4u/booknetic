import { DateTime } from "luxon";
import { describe, expect, it, vi } from "vitest";
import { AvailabilityError, previewAvailability } from "./availability.server";

function fakeDb(offering: Record<string, unknown> | null, rules: Record<string, unknown>[], appointments: Record<string, unknown>[] = []) {
  return {
    offering: { findFirst: vi.fn(async () => offering) },
    scheduleRule: { findMany: vi.fn(async () => rules) },
    extraHours: { findMany: vi.fn(async () => []) },
    closure: { findMany: vi.fn(async () => []) },
    appointment: { findMany: vi.fn(async () => appointments) },
  };
}

const monday = DateTime.utc(2027, 1, 4);

describe("previewAvailability", () => {
  it("throws when the offering doesn't exist", async () => {
    const db = fakeDb(null, []);
    await expect(previewAvailability(db as never, "missing", monday, monday.plus({ days: 1 }), monday.minus({ days: 1 }), "UTC")).rejects.toThrow(AvailabilityError);
  });

  it("maps DB rows into engine input and returns real computed slots", async () => {
    const offering = {
      id: "offering-1", durationMin: 60, slotIntervalMin: 60, bufferBefore: 0, bufferAfter: 0,
      capacity: 1, minNoticeHours: 0, maxAdvanceDays: 60,
      professionals: [{ professionalId: "pro-1" }],
    };
    const rules = [{ professionalId: "pro-1", offeringId: null, weekday: monday.weekday % 7, startTime: "09:00", endTime: "12:00", timezone: "UTC" }];
    const db = fakeDb(offering, rules);

    const slots = await previewAvailability(db as never, "offering-1", monday, monday.plus({ days: 1 }), monday.minus({ days: 1 }), "UTC");

    expect(slots.map((s) => s.startAt.hour)).toEqual([9, 10, 11]);
    expect(slots.every((s) => s.professionalId === "pro-1")).toBe(true);
  });

  it("excludes a slot already fully booked by an existing appointment", async () => {
    const offering = {
      id: "offering-1", durationMin: 60, slotIntervalMin: 60, bufferBefore: 0, bufferAfter: 0,
      capacity: 1, minNoticeHours: 0, maxAdvanceDays: 60,
      professionals: [{ professionalId: "pro-1" }],
    };
    const rules = [{ professionalId: "pro-1", offeringId: null, weekday: monday.weekday % 7, startTime: "09:00", endTime: "11:00", timezone: "UTC" }];
    const appointments = [{
      offeringId: "offering-1", professionalId: "pro-1", status: "CONFIRMED", quantity: 1,
      startAt: monday.set({ hour: 9 }).toJSDate(), endAt: monday.set({ hour: 10 }).toJSDate(),
    }];
    const db = fakeDb(offering, rules, appointments);

    const slots = await previewAvailability(db as never, "offering-1", monday, monday.plus({ days: 1 }), monday.minus({ days: 1 }), "UTC");

    expect(slots.map((s) => s.startAt.hour)).toEqual([10]);
  });
});
