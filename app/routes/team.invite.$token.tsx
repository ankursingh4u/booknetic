import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { createTeamSessionCookie } from "../core/auth/team-session.server";
import { getRawClient } from "../core/db/client.server";
import { claimInvite } from "../modules/roster/invite.server";

export async function loader({ params }: LoaderFunctionArgs) {
  const seat = await claimInvite(getRawClient(), params.token ?? "");
  if (!seat) throw new Response("This invite link is invalid or has expired.", { status: 404 });
  const cookie = await createTeamSessionCookie({
    seatId: seat.id, professionalId: seat.professionalId!, workspaceId: seat.workspaceId, sessionVersion: seat.sessionVersion,
  });
  return redirect("/team", { headers: { "Set-Cookie": cookie } });
}
