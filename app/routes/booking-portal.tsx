import { DateTime } from "luxon";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { getRawClient } from "../core/db/client.server";
import { cancelAppointment } from "../modules/reservations/cancel.server";
import { resolveAppointmentByToken } from "../modules/reservations/portal.server";

export async function loader({ params }: LoaderFunctionArgs) {
  const appointment = await resolveAppointmentByToken(getRawClient(), params.token ?? "");
  if (!appointment) throw new Response("We couldn't find that booking.", { status: 404 });
  return { appointment };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const appointment = await resolveAppointmentByToken(getRawClient(), params.token ?? "");
  if (!appointment) throw new Response("We couldn't find that booking.", { status: 404 });
  const form = await request.formData();
  if (String(form.get("intent")) === "cancel") {
    await cancelAppointment(getRawClient(), appointment.workspaceId, appointment.id);
  }
  return { ok: true };
}

export default function BookingPortal() {
  const { appointment } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const cancelled = appointment.status === "CANCELLED" || actionData?.ok;
  const timezone = appointment.site.timezone;
  const start = DateTime.fromJSDate(appointment.startAt).setZone(timezone);

  return <main className="bkn-login"><section className="bkn-login-card">
    <p className="bkn-eyebrow">{appointment.offering.title}</p>
    <h1>{cancelled ? "Booking cancelled" : "Your booking"}</h1>
    <p>{start.toFormat("cccc, LLLL d 'at' h:mm a")} — {appointment.site.name}</p>
    <p>With {appointment.professional.firstName} {appointment.professional.lastName}</p>
    {!cancelled ? (
      <Form method="post">
        <input type="hidden" name="intent" value="cancel" />
        <button type="submit" disabled={navigation.state !== "idle"}>
          {navigation.state !== "idle" ? "Cancelling…" : "Cancel this booking"}
        </button>
      </Form>
    ) : <p>This booking has been cancelled. Contact the store if that's a mistake.</p>}
  </section></main>;
}
