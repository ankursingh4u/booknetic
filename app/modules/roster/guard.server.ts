import type { PrismaClient } from "@prisma/client";
import { readTeamSession } from "../../core/auth/team-session.server";

const LOGIN_REDIRECT = new Response(null, { status: 302, headers: { Location: "/team/login" } });

/** The seat row is re-checked live (not just the signed cookie) so a revoked seat or a reissued
 * invite (which bumps sessionVersion) invalidates every existing session immediately. */
export async function requireTeamSeat(request: Request, client: Pick<PrismaClient, "rosterSeat">) {
  const session = await readTeamSession(request);
  if (!session) throw LOGIN_REDIRECT;
  const seat = await client.rosterSeat.findFirst({ where: { id: session.seatId, active: true } });
  if (!seat || seat.sessionVersion !== session.sessionVersion) throw LOGIN_REDIRECT;
  return { session, seat };
}
