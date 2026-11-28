import { describe, expect, it, vi } from "vitest";
import { claimInvite, createInviteToken } from "./invite.server";

function fakeDb() {
  const seats = new Map<string, Record<string, unknown>>();
  let nextId = 1;
  return {
    seats,
    rosterSeat: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        for (const seat of seats.values()) {
          if (where.workspaceId !== undefined && seat.workspaceId !== where.workspaceId) continue;
          if (where.professionalId !== undefined && seat.professionalId !== where.professionalId) continue;
          if (where.inviteTokenHash !== undefined && seat.inviteTokenHash !== where.inviteTokenHash) continue;
          if (where.inviteExpiresAt && seat.inviteExpiresAt && !((seat.inviteExpiresAt as Date) > (where.inviteExpiresAt as { gt: Date }).gt)) continue;
          return seat;
        }
        return null;
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = "seat-" + nextId++;
        const row = { id, sessionVersion: 0, ...data };
        seats.set(id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = { ...seats.get(where.id), ...data };
        seats.set(where.id, row);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const seat = seats.get(where.id as string);
        if (!seat || seat.inviteTokenHash !== where.inviteTokenHash) return { count: 0 };
        const next = { ...seat };
        for (const [key, value] of Object.entries(data)) {
          next[key] = typeof value === "object" && value !== null && "increment" in value
            ? (next[key] as number) + (value as { increment: number }).increment
            : value;
        }
        seats.set(seat.id as string, next);
        return { count: 1 };
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => seats.get(where.id)!),
    },
  };
}

describe("createInviteToken / claimInvite", () => {
  it("claims a fresh invite exactly once, activating the seat", async () => {
    const db = fakeDb();
    const now = new Date("2027-01-01T00:00:00.000Z");
    const token = await createInviteToken(db as never, "workspace-1", "pro-1", "pro@example.com", now);

    const claimed = await claimInvite(db as never, token, now);

    expect(claimed?.active).toBe(true);
    expect(claimed?.inviteTokenHash).toBeNull();
  });

  it("rejects a second claim attempt with the same token", async () => {
    const db = fakeDb();
    const now = new Date("2027-01-01T00:00:00.000Z");
    const token = await createInviteToken(db as never, "workspace-1", "pro-1", "pro@example.com", now);
    await claimInvite(db as never, token, now);

    const second = await claimInvite(db as never, token, now);

    expect(second).toBeNull();
  });

  it("rejects an expired invite", async () => {
    const db = fakeDb();
    const issuedAt = new Date("2027-01-01T00:00:00.000Z");
    const later = new Date("2027-01-10T00:00:00.000Z");
    const token = await createInviteToken(db as never, "workspace-1", "pro-1", "pro@example.com", issuedAt, 60);

    const claimed = await claimInvite(db as never, token, later);

    expect(claimed).toBeNull();
  });

  it("rejects an unknown token", async () => {
    const db = fakeDb();
    const claimed = await claimInvite(db as never, "not-a-real-token", new Date());
    expect(claimed).toBeNull();
  });
});
