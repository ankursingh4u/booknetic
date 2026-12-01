import { describe, expect, it, vi } from "vitest";
import { createCalendarEvent, deleteCalendarEvent, refreshAccessToken } from "./client.server";

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body } as Response;
}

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
