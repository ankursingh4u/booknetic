import { describe, expect, it, vi } from "vitest";
import { createScheduleRule, deleteScheduleRule, listScheduleRulesForProfessional } from "./rules.server";

function fakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  let nextId = 1;
  return {
    rows,
    scheduleRule: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = "rule-" + nextId++;
        const row = { ...data, id };
        rows.set(id, row);
        return row;
      }),
      findMany: vi.fn(async ({ where }: { where: { professionalId: string } }) =>
        [...rows.values()].filter((row) => row.professionalId === where.professionalId)),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        rows.delete(where.id);
        return {};
      }),
    },
  };
}

const validInput = { professionalId: "pro-1", offeringId: null, weekday: 1, startTime: "09:00", endTime: "17:00", timezone: "UTC" };

describe("createScheduleRule", () => {
  it("persists a valid weekly rule", async () => {
    const db = fakeDb();
    const rule = await createScheduleRule(db as never, "workspace-1", validInput);
    expect(rule.weekday).toBe(1);
    expect(db.rows.size).toBe(1);
  });

  it("rejects a rule whose start and end time are identical", async () => {
    const db = fakeDb();
    await expect(createScheduleRule(db as never, "workspace-1", { ...validInput, endTime: "09:00" })).rejects.toThrow();
  });

  it("rejects an invalid IANA timezone", async () => {
    const db = fakeDb();
    await expect(createScheduleRule(db as never, "workspace-1", { ...validInput, timezone: "Not/AZone" })).rejects.toThrow();
  });
});

describe("listScheduleRulesForProfessional / deleteScheduleRule", () => {
  it("lists only rules for the given professional and reflects deletion", async () => {
    const db = fakeDb();
    const a = await createScheduleRule(db as never, "workspace-1", validInput);
    await createScheduleRule(db as never, "workspace-1", { ...validInput, professionalId: "pro-2" });

    expect(await listScheduleRulesForProfessional(db as never, "pro-1")).toHaveLength(1);

    await deleteScheduleRule(db as never, a.id as string);
    expect(await listScheduleRulesForProfessional(db as never, "pro-1")).toHaveLength(0);
  });
});
