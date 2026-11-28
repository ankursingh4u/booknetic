import { describe, expect, it, vi } from "vitest";
import { recordInboundEvent } from "./dedupe.server";

class FakeUniqueConstraintError extends Error {
  code = "P2002";
}

function fakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  let nextId = 1;
  return {
    inboundEvent: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const key = `${data.workspaceId}:${data.externalId}`;
        if (rows.has(key)) throw new FakeUniqueConstraintError("duplicate");
        const id = "event-" + nextId++;
        const row = { ...data, id };
        rows.set(key, row);
        return row;
      }),
      findFirst: vi.fn(async ({ where }: { where: { workspaceId: string; externalId: string } }) =>
        rows.get(`${where.workspaceId}:${where.externalId}`) ?? null),
    },
  };
}

describe("recordInboundEvent", () => {
  it("records a first-time delivery as new", async () => {
    const db = fakeDb();
    const result = await recordInboundEvent(db as never, "workspace-1", "orders/paid", "evt-1", { id: 1 });
    expect(result.isNew).toBe(true);
  });

  it("treats a repeated delivery id as a no-op duplicate, not an error", async () => {
    const db = fakeDb();
    await recordInboundEvent(db as never, "workspace-1", "orders/paid", "evt-1", { id: 1 });

    const result = await recordInboundEvent(db as never, "workspace-1", "orders/paid", "evt-1", { id: 1 });

    expect(result.isNew).toBe(false);
  });

  it("scopes duplicate detection per workspace, not globally", async () => {
    const db = fakeDb();
    await recordInboundEvent(db as never, "workspace-1", "orders/paid", "evt-1", { id: 1 });

    const result = await recordInboundEvent(db as never, "workspace-2", "orders/paid", "evt-1", { id: 1 });

    expect(result.isNew).toBe(true);
  });
});
