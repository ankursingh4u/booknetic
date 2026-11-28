import type { PrismaClient } from "@prisma/client";
import { googleOAuthConfig } from "../calendar/config.server";
import { removeAppointmentFromCalendar } from "../calendar/sync.server";
import { queueAppointmentNotification } from "../comms/outbox.server";

/** Cancelling only reduces occupied capacity, so it never races the same way creation does —
 * no advisory lock needed, just an idempotent status update plus the cancellation notification. */
export async function cancelAppointment(client: PrismaClient, workspaceId: string, appointmentId: string, now = new Date()) {
  const appointment = await client.appointment.findFirst({ where: { id: appointmentId, workspaceId } });
  if (!appointment || appointment.status === "CANCELLED") return appointment;

  const updated = await client.appointment.update({ where: { id: appointmentId }, data: { status: "CANCELLED" } });
  await queueAppointmentNotification(client, workspaceId, appointmentId, "CANCELLATION", now);

  const { clientId, clientSecret } = googleOAuthConfig();
  await removeAppointmentFromCalendar(client, workspaceId, appointmentId, clientId, clientSecret, now);
  return updated;
}
