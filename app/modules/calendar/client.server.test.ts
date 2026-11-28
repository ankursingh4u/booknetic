import { describe, expect, it, vi } from "vitest";
import { createCalendarEvent, deleteCalendarEvent, exchangeCodeForTokens, refreshAccessToken } from "./client.server";

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body } as Response;
}

describe("exchangeCodeForTokens", () => {
  it("posts the authorization code and returns parsed tokens", async () => {
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => jsonResponse({ access_token: "a1", refresh_token: "r1", expires_in: 3600 }));
    const now = new Date("2027-01-01T00:00:00.000Z");

    const tokens = await exchangeCodeForTokens("code-1", "https://booknetic.site/auth/google/callback", "client-id", "client-secret", now, fetchImpl as unknown as typeof fetch);

    expect(tokens).toEqual({ accessToken: "a1", refreshToken: "r1", expiresAt: new Date("2027-01-01T01:00:00.000Z") });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(String(init!.body)).toContain("code=code-1");
  });

  it("throws on a non-ok response", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}, false, 400));
    await expect(exchangeCodeForTokens("bad", "redirect", "id", "secret", new Date(), fetchImpl)).rejects.toThrow();
  });
});

describe("refreshAccessToken", () => {
  it("exchanges a refresh token for a fresh access token", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ access_token: "a2", expires_in: 1800 }));
    const now = new Date("2027-01-01T00:00:00.000Z");

    const tokens = await refreshAccessToken("refresh-1", "client-id", "client-secret", now, fetchImpl);

    expect(tokens).toEqual({ accessToken: "a2", expiresAt: new Date("2027-01-01T00:30:00.000Z") });
  });
});

describe("createCalendarEvent / deleteCalendarEvent", () => {
  it("creates an event and returns its id", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ id: "evt-1" }));
    const id = await createCalendarEvent("token", "calendar-1", {
      summary: "Haircut", startAt: new Date("2027-01-01T09:00:00.000Z"), endAt: new Date("2027-01-01T09:30:00.000Z"), timezone: "UTC",
    }, fetchImpl);
    expect(id).toBe("evt-1");
  });

  it("treats a 404 on delete as already-gone, not an error", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}, false, 404));
    await expect(deleteCalendarEvent("token", "calendar-1", "evt-1", fetchImpl)).resolves.toBeUndefined();
  });

  it("throws on a genuine delete failure", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}, false, 500));
    await expect(deleteCalendarEvent("token", "calendar-1", "evt-1", fetchImpl)).rejects.toThrow();
  });
});
