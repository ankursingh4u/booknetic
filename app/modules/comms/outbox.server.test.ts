import { describe, expect, it, vi } from "vitest";
import { queueAppointmentNotification } from "./outbox.server";

class FakeUniqueConstraintError extends Error {
  code = "P2002";
}

function fakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  let nextId = 1;
  return {
    rows,
    dispatchTask: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (rows.has(data.dedupeKey as string)) throw new FakeUniqueConstraintError("duplicate");
        const id = "task-" + nextId++;
        const row = { ...data, id };
        rows.set(data.dedupeKey as string, row);
        return row;
      }),
    },
  };
}

describe("queueAppointmentNotification", () => {
  it("creates a dispatch task scheduled to run immediately by default", async () => {
    const db = fakeDb();
    const now = new Date("2027-01-01T00:00:00.000Z");
    const task = await queueAppointmentNotification(db as never, "workspace-1", "appointment-1", "CONFIRMATION", now);
    expect(task?.kind).toBe("CONFIRMATION");
    expect(task?.runAt).toEqual(now);
  });

  it("is idempotent — queuing the same kind for the same appointment twice is a no-op", async () => {
    const db = fakeDb();
    const now = new Date("2027-01-01T00:00:00.000Z");
    await queueAppointmentNotification(db as never, "workspace-1", "appointment-1", "CONFIRMATION", now);
    const second = await queueAppointmentNotification(db as never, "workspace-1", "appointment-1", "CONFIRMATION", now);
    expect(db.rows.size).toBe(1);
    expect(second).toBeNull();
  });

  it("schedules a reminder ahead of the appointment using the given offset", async () => {
    const db = fakeDb();
    const expectedStartAt = new Date("2027-01-02T09:00:00.000Z");
    const task = await queueAppointmentNotification(db as never, "workspace-1", "appointment-1", "REMINDER", expectedStartAt, 60);
    expect(task?.runAt).toEqual(new Date("2027-01-02T08:00:00.000Z"));
  });
});
