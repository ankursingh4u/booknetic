import { createCookieSessionStorage } from "react-router";

export interface TeamSessionData {
  seatId: string;
  professionalId: string;
  workspaceId: string;
  sessionVersion: number;
}

const storage = createCookieSessionStorage<TeamSessionData>({
  cookie: {
    name: "bkn_team_session",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    secrets: [process.env.SESSION_SECRET || "dev-secret-change-me"],
    path: "/team",
    maxAge: 60 * 60 * 24 * 30,
  },
});

export async function createTeamSessionCookie(data: TeamSessionData): Promise<string> {
  const session = await storage.getSession();
  session.set("seatId", data.seatId);
  session.set("professionalId", data.professionalId);
  session.set("workspaceId", data.workspaceId);
  session.set("sessionVersion", data.sessionVersion);
  return storage.commitSession(session);
}

export async function readTeamSession(request: Request): Promise<TeamSessionData | null> {
  const session = await storage.getSession(request.headers.get("Cookie"));
  const seatId = session.get("seatId");
  if (!seatId) return null;
  return {
    seatId,
    professionalId: session.get("professionalId")!,
    workspaceId: session.get("workspaceId")!,
    sessionVersion: session.get("sessionVersion") ?? 0,
  };
}

export async function destroyTeamSessionCookie(request: Request): Promise<string> {
  const session = await storage.getSession(request.headers.get("Cookie"));
  return storage.destroySession(session);
}
