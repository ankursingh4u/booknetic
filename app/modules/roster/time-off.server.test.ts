import { describe, expect, it, vi } from "vitest";
import { listTimeOffForProfessional, requestTimeOff, setTimeOffStatus } from "./time-off.server";

function fakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  let nextId = 1;
  return {
    rows,
    leaveRequest: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = "leave-" + nextId++;
        const row = { id, status: "PENDING", ...data };
        rows.set(id, row);
        return row;
      }),
      findMany: vi.fn(async ({ where }: { where: { professionalId: string } }) =>
        [...rows.values()].filter((row) => row.professionalId === where.professionalId)),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = { ...rows.get(where.id), ...data };
        rows.set(where.id, row);
        return row;
      }),
    },
  };
}

const startAt = new Date("2027-02-01T00:00:00.000Z");
const endAt = new Date("2027-02-03T00:00:00.000Z");

describe("requestTimeOff / listTimeOffForProfessional", () => {
  it("creates a pending time-off request", async () => {
    const db = fakeDb();
    const request = await requestTimeOff(db as never, "workspace-1", "pro-1", startAt, endAt, "Vacation");
    expect(request.status).toBe("PENDING");
  });

  it("rejects an end date before the start date", async () => {
    const db = fakeDb();
    await expect(requestTimeOff(db as never, "workspace-1", "pro-1", endAt, startAt)).rejects.toThrow();
  });

  it("lists only the requesting professional's time off", async () => {
    const db = fakeDb();
    await requestTimeOff(db as never, "workspace-1", "pro-1", startAt, endAt);
    await requestTimeOff(db as never, "workspace-1", "pro-2", startAt, endAt);
    expect(await listTimeOffForProfessional(db as never, "pro-1")).toHaveLength(1);
  });
});

describe("setTimeOffStatus", () => {
  it("approves a pending request", async () => {
    const db = fakeDb();
    const request = await requestTimeOff(db as never, "workspace-1", "pro-1", startAt, endAt);
    const updated = await setTimeOffStatus(db as never, request.id as string, "APPROVED");
    expect(updated.status).toBe("APPROVED");
  });
});
