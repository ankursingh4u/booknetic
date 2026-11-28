import { describe, expect, it, vi } from "vitest";
import { consumeOAuthState, createOAuthState } from "./oauth-state.server";

function fakeDb() {
  const rows = new Map<string, Record<string, unknown>>();
  let nextId = 1;
  return {
    rows,
    calendarOAuthState: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = "state-" + nextId++;
        const row = { id, usedAt: null, ...data };
        rows.set(id, row);
        return row;
      }),
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
      updateMany: vi.fn(async ({ where, data }: { where: { id: string; usedAt: null; expiresAt: { gt: Date } }; data: Record<string, unknown> }) => {
        const row = rows.get(where.id);
        if (!row || row.usedAt !== null || !((row.expiresAt as Date) > where.expiresAt.gt)) return { count: 0 };
        rows.set(where.id, { ...row, ...data });
        return { count: 1 };
      }),
    },
  };
}

describe("createOAuthState / consumeOAuthState", () => {
  it("consumes a fresh state exactly once", async () => {
    const db = fakeDb();
    const now = new Date("2027-01-01T00:00:00.000Z");
    const issued = await createOAuthState(db as never, "workspace-1", "pro-1", now);

    const consumed = await consumeOAuthState(db as never, issued.id, issued.nonce, now);
    expect(consumed?.workspaceId).toBe("workspace-1");

    const second = await consumeOAuthState(db as never, issued.id, issued.nonce, now);
    expect(second).toBeNull();
  });

  it("rejects the wrong nonce", async () => {
    const db = fakeDb();
    const now = new Date("2027-01-01T00:00:00.000Z");
    const issued = await createOAuthState(db as never, "workspace-1", "pro-1", now);
    expect(await consumeOAuthState(db as never, issued.id, "wrong-nonce", now)).toBeNull();
  });

  it("rejects an expired state", async () => {
    const db = fakeDb();
    const issuedAt = new Date("2027-01-01T00:00:00.000Z");
    const later = new Date("2027-01-01T01:00:00.000Z");
    const issued = await createOAuthState(db as never, "workspace-1", "pro-1", issuedAt, 15);
    expect(await consumeOAuthState(db as never, issued.id, issued.nonce, later)).toBeNull();
  });

  it("rejects an unknown state id", async () => {
    const db = fakeDb();
    expect(await consumeOAuthState(db as never, "missing", "nonce", new Date())).toBeNull();
  });
});
