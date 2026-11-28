import { DateTime } from "luxon";

export interface ExportableAppointment {
  id: string;
  status: string;
  startAt: Date;
  endAt: Date;
  customerName: string | null;
  customerEmail: string;
  priceCents: number;
  offeringTitle: string;
}

const HEADER = ["id", "status", "start_at", "end_at", "customer_name", "customer_email", "price", "offering"];

function csvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function buildBookingsCsv(appointments: ExportableAppointment[], timezone: string): string {
  const rows = appointments.map((appointment) => [
    appointment.id,
    appointment.status,
    DateTime.fromJSDate(appointment.startAt).setZone(timezone).toISO() ?? "",
    DateTime.fromJSDate(appointment.endAt).setZone(timezone).toISO() ?? "",
    appointment.customerName ?? "",
    appointment.customerEmail,
    (appointment.priceCents / 100).toFixed(2),
    appointment.offeringTitle,
  ].map(csvField).join(","));

  return [HEADER.join(","), ...rows].join("\n") + "\n";
}
