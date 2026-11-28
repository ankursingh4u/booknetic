import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

type RosterDb = Pick<PrismaClient, "rosterSeat">;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Returns the raw token — the only moment it exists outside the hash — for the caller to send
 * by email. Reissuing for a professional who already has a seat resets it to pending. */
export async function createInviteToken(
  db: RosterDb, workspaceId: string, professionalId: string, email: string, now = new Date(), ttlMinutes = 60 * 24 * 7,
) {
  const token = randomBytes(32).toString("hex");
  const inviteTokenHash = hashToken(token);
  const inviteExpiresAt = new Date(now.getTime() + ttlMinutes * 60_000);

  const existing = await db.rosterSeat.findFirst({ where: { workspaceId, professionalId } });
  if (existing) {
    await db.rosterSeat.update({ where: { id: existing.id }, data: { email, inviteTokenHash, inviteExpiresAt, active: false } });
  } else {
    await db.rosterSeat.create({ data: { workspaceId, professionalId, email, inviteTokenHash, inviteExpiresAt, active: false } });
  }
  return token;
}

/** Atomic claim: the updateMany's where-clause re-checks the hash and expiry that findFirst just
 * read, so a second concurrent claim attempt (or a replayed request) sees count !== 1 and fails
 * cleanly instead of activating the seat twice. */
export async function claimInvite(db: RosterDb, rawToken: string, now = new Date()) {
  const inviteTokenHash = hashToken(rawToken);
  const seat = await db.rosterSeat.findFirst({ where: { inviteTokenHash, inviteExpiresAt: { gt: now } } });
  if (!seat) return null;

  const claimed = await db.rosterSeat.updateMany({
    where: { id: seat.id as string, inviteTokenHash, inviteExpiresAt: { gt: now } },
    data: { inviteTokenHash: null, inviteExpiresAt: null, active: true, sessionVersion: { increment: 1 } },
  });
  if (claimed.count !== 1) return null;
  return db.rosterSeat.findUniqueOrThrow({ where: { id: seat.id as string } });
}
