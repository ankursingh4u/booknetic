import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { createNonce, verifyNonce } from "./secrets.server";

type OAuthStateDb = Pick<PrismaClient, "calendarOAuthState">;

export async function createOAuthState(db: OAuthStateDb, workspaceId: string, professionalId: string | undefined, now = new Date(), ttlMinutes = 15) {
  const { nonce, nonceHash } = createNonce();
  const verifier = randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
  const state = await db.calendarOAuthState.create({
    data: { workspaceId, professionalId: professionalId ?? null, nonceHash, verifier, expiresAt },
  });
  return { id: state.id, nonce, verifier };
}

/** The OAuth state row and the first-party browser nonce together authorize this one-time
 * callback. Atomic claim via updateMany's re-checked where-clause prevents a replayed callback
 * (or two tabs racing the same flow) from consuming the same state twice. */
export async function consumeOAuthState(db: OAuthStateDb, id: string, nonce: string, now = new Date()) {
  const state = await db.calendarOAuthState.findFirst({ where: { id } });
  if (!state || state.usedAt || state.expiresAt <= now || !verifyNonce(state.nonceHash, nonce)) return null;

  const claimed = await db.calendarOAuthState.updateMany({
    where: { id, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  if (claimed.count !== 1) return null;
  return state;
}
