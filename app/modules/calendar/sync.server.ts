import type { PrismaClient } from "@prisma/client";
import { createCalendarEvent, deleteCalendarEvent, refreshAccessToken } from "./client.server";

type SyncDb = Pick<PrismaClient, "workspace" | "appointment" | "offering">;

interface SyncDeps {
  refreshAccessToken: typeof refreshAccessToken;
  createCalendarEvent: typeof createCalendarEvent;
  deleteCalendarEvent: typeof deleteCalendarEvent;
}

async function recordSyncError(db: SyncDb, workspaceId: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  await db.workspace.update({ where: { id: workspaceId }, data: { googleSyncError: message } }).catch(() => {});
}

/** Calendar sync is best-effort by design (hard rule: never blocks booking) — every failure path
 * is caught, recorded on Workspace.googleSyncError for the admin to see, and swallowed rather
 * than rethrown. A workspace with no Google connection is a silent no-op, not an error. */
export async function syncAppointmentToCalendar(
  db: SyncDb, workspaceId: string, appointmentId: string, clientId: string, clientSecret: string, now = new Date(), deps: Partial<SyncDeps> = {},
): Promise<void> {
  const refresh = deps.refreshAccessToken ?? refreshAccessToken;
  const create = deps.createCalendarEvent ?? createCalendarEvent;
  try {
    const workspace = await db.workspace.findFirst({ where: { id: workspaceId } });
    if (!workspace?.googleRefreshToken || !workspace.googleCalendarId) return;
    const appointment = await db.appointment.findFirst({ where: { id: appointmentId } });
    if (!appointment) return;
    const offering = await db.offering.findFirst({ where: { id: appointment.offeringId } });

    const tokens = await refresh(workspace.googleRefreshToken, clientId, clientSecret, now);
    const eventId = await create(tokens.accessToken, workspace.googleCalendarId, {
      summary: offering?.title ?? "Appointment", startAt: appointment.startAt, endAt: appointment.endAt, timezone: workspace.timezone,
    });

    await db.appointment.update({ where: { id: appointmentId }, data: { googleEventId: eventId, googleEventCalendarId: workspace.googleCalendarId } });
    await db.workspace.update({ where: { id: workspaceId }, data: { googleSyncError: null } });
  } catch (error) {
    await recordSyncError(db, workspaceId, error);
  }
}

export async function removeAppointmentFromCalendar(
  db: SyncDb, workspaceId: string, appointmentId: string, clientId: string, clientSecret: string, now = new Date(), deps: Partial<SyncDeps> = {},
): Promise<void> {
  const refresh = deps.refreshAccessToken ?? refreshAccessToken;
  const remove = deps.deleteCalendarEvent ?? deleteCalendarEvent;
  try {
    const appointment = await db.appointment.findFirst({ where: { id: appointmentId } });
    if (!appointment?.googleEventId || !appointment.googleEventCalendarId) return;
    const workspace = await db.workspace.findFirst({ where: { id: workspaceId } });
    if (!workspace?.googleRefreshToken) return;

    const tokens = await refresh(workspace.googleRefreshToken, clientId, clientSecret, now);
    await remove(tokens.accessToken, appointment.googleEventCalendarId, appointment.googleEventId);
  } catch (error) {
    await recordSyncError(db, workspaceId, error);
  }
}
