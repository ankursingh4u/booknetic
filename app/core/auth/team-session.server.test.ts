import { describe, expect, it } from "vitest";
import { createTeamSessionCookie, destroyTeamSessionCookie, readTeamSession } from "./team-session.server";

const data = { seatId: "seat-1", professionalId: "pro-1", workspaceId: "workspace-1", sessionVersion: 1 };

function cookieHeaderFrom(setCookie: string): string {
  return setCookie.split(";")[0] ?? "";
}

describe("team session cookie", () => {
  it("round-trips the session data through a Set-Cookie / Cookie header pair", async () => {
    const setCookie = await createTeamSessionCookie(data);
    const request = new Request("https://booknetic.site/team", { headers: { Cookie: cookieHeaderFrom(setCookie) } });

    const session = await readTeamSession(request);

    expect(session).toEqual(data);
  });

  it("returns null when there is no session cookie at all", async () => {
    const request = new Request("https://booknetic.site/team");
    expect(await readTeamSession(request)).toBeNull();
  });

  it("returns null for a tampered cookie value", async () => {
    const setCookie = await createTeamSessionCookie(data);
    const cookie = cookieHeaderFrom(setCookie).replace(/.$/, "x");
    const request = new Request("https://booknetic.site/team", { headers: { Cookie: cookie } });

    expect(await readTeamSession(request)).toBeNull();
  });

  it("clears the session on destroy", async () => {
    const destroyed = await destroyTeamSessionCookie(new Request("https://booknetic.site/team"));
    expect(destroyed).toMatch(/bkn_team_session=;/);
  });
});
