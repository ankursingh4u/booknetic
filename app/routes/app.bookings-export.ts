import type { LoaderFunctionArgs } from "react-router";
import { requireWorkspace } from "../core/auth/admin.server";
import { logAccess } from "../modules/audit/access-log.server";
import { buildBookingsCsv, type ExportableAppointment } from "../modules/reservations/export.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db, session } = await requireWorkspace(request);
  const appointments = await db.appointment.findMany({
    orderBy: { startAt: "desc" }, take: 2000,
    select: { id: true, status: true, startAt: true, endAt: true, customerName: true, customerEmail: true, priceCents: true, offeringId: true },
  });
  const offerings = await db.offering.findMany({ select: { id: true, title: true } });
  const titleById = new Map(offerings.map((o) => [o.id, o.title]));

  const rows: ExportableAppointment[] = appointments.map((appointment) => ({
    ...appointment, offeringTitle: titleById.get(appointment.offeringId) ?? "Unknown",
  }));

  await logAccess(db, workspace.id, String(session.onlineAccessInfo?.associated_user.id ?? "merchant"), "export_bookings", rows.length);

  const csv = buildBookingsCsv(rows, workspace.timezone ?? "UTC");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bookings-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
