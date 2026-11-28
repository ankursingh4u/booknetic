import { describe, expect, it, vi } from "vitest";
import { removeAppointmentFromCalendar, syncAppointmentToCalendar } from "./sync.server";

function fakeDb(options: {
  workspace: Record<string, unknown> | null;
  appointment: Record<string, unknown> | null;
  offering?: Record<string, unknown> | null;
}) {
  const workspace = { ...options.workspace };
  const appointment = { ...options.appointment };
  return {
    workspace: {
      findFirst: vi.fn(async () => (options.workspace ? workspace : null)),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(workspace, data); return workspace; }),
    },
    appointment: {
      findFirst: vi.fn(async () => (options.appointment ? appointment : null)),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(appointment, data); return appointment; }),
    },
    offering: {
      findFirst: vi.fn(async () => options.offering ?? { title: "Haircut" }),
    },
    _workspace: workspace,
    _appointment: appointment,
  };
}

const now = new Date("2027-01-01T00:00:00.000Z");

describe("syncAppointmentToCalendar", () => {
  it("is a no-op when the workspace has no Google Calendar connected", async () => {
    const db = fakeDb({ workspace: { id: "workspace-1", googleRefreshToken: null }, appointment: { id: "appt-1" } });
    const refresh = vi.fn();
    const create = vi.fn();

    await syncAppointmentToCalendar(db as never, "workspace-1", "appt-1", "client-id", "client-secret", now, { refreshAccessToken: refresh, createCalendarEvent: create });

    expect(refresh).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("creates the event and stamps the appointment on success", async () => {
    const db = fakeDb({
      workspace: { id: "workspace-1", googleRefreshToken: "refresh-1", googleCalendarId: "cal-1", timezone: "UTC" },
      appointment: { id: "appt-1", offeringId: "offering-1", startAt: now, endAt: now },
    });
    const refresh = vi.fn(async () => ({ accessToken: "token-1", expiresAt: now }));
    const create = vi.fn(async () => "event-1");

    await syncAppointmentToCalendar(db as never, "workspace-1", "appt-1", "client-id", "client-secret", now, { refreshAccessToken: refresh, createCalendarEvent: create });

    expect(db._appointment.googleEventId).toBe("event-1");
    expect(db._workspace.googleSyncError).toBeNull();
  });

  it("records the error and never throws when the Google API call fails", async () => {
    const db = fakeDb({
      workspace: { id: "workspace-1", googleRefreshToken: "refresh-1", googleCalendarId: "cal-1", timezone: "UTC" },
      appointment: { id: "appt-1", offeringId: "offering-1", startAt: now, endAt: now },
    });
    const refresh = vi.fn(async () => { throw new Error("token expired"); });

    await expect(syncAppointmentToCalendar(db as never, "workspace-1", "appt-1", "client-id", "client-secret", now, { refreshAccessToken: refresh })).resolves.toBeUndefined();

    expect(db._workspace.googleSyncError).toBe("token expired");
  });
});

describe("removeAppointmentFromCalendar", () => {
  it("is a no-op when the appointment was never synced", async () => {
    const db = fakeDb({ workspace: { id: "workspace-1", googleRefreshToken: "refresh-1" }, appointment: { id: "appt-1", googleEventId: null } });
    const del = vi.fn();
    await removeAppointmentFromCalendar(db as never, "workspace-1", "appt-1", "client-id", "client-secret", now, { deleteCalendarEvent: del });
    expect(del).not.toHaveBeenCalled();
  });

  it("deletes the synced event", async () => {
    const db = fakeDb({
      workspace: { id: "workspace-1", googleRefreshToken: "refresh-1" },
      appointment: { id: "appt-1", googleEventId: "event-1", googleEventCalendarId: "cal-1" },
    });
    const refresh = vi.fn(async () => ({ accessToken: "token-1", expiresAt: now }));
    const del = vi.fn(async () => {});

    await removeAppointmentFromCalendar(db as never, "workspace-1", "appt-1", "client-id", "client-secret", now, { refreshAccessToken: refresh, deleteCalendarEvent: del });

    expect(del).toHaveBeenCalledWith("token-1", "cal-1", "event-1");
  });
});
