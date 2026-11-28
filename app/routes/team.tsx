import { DateTime } from "luxon";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { getRawClient } from "../core/db/client.server";
import { requireTeamSeat } from "../modules/roster/guard.server";
import { listTimeOffForProfessional, requestTimeOff } from "../modules/roster/time-off.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const client = getRawClient();
  const { seat } = await requireTeamSeat(request, client);
  const professional = await client.professional.findFirst({ where: { id: seat.professionalId! } });
  const [upcoming, timeOff] = await Promise.all([
    client.appointment.findMany({
      where: { professionalId: seat.professionalId!, status: { in: ["PENDING", "CONFIRMED"] }, startAt: { gte: new Date() } },
      orderBy: { startAt: "asc" }, take: 25,
    }),
    listTimeOffForProfessional(client, seat.professionalId!),
  ]);
  return { professional, upcoming, timeOff, timezone: professional?.timezone ?? "UTC" };
}

export async function action({ request }: ActionFunctionArgs) {
  const client = getRawClient();
  const { seat } = await requireTeamSeat(request, client);
  const form = await request.formData();
  await requestTimeOff(
    client, seat.workspaceId, seat.professionalId!,
    new Date(String(form.get("startAt"))), new Date(String(form.get("endAt"))),
    String(form.get("reason") || "") || undefined,
  );
  return { ok: true };
}

export default function TeamDashboard() {
  const { professional, upcoming, timeOff, timezone } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();

  return <main className="bkn-team">
    <h1>Hi {professional?.firstName}</h1>

    <section>
      <h2>Upcoming appointments</h2>
      {upcoming.length === 0 ? <p>Nothing scheduled.</p> : upcoming.map((appointment) => (
        <p key={appointment.id}>{DateTime.fromJSDate(appointment.startAt).setZone(timezone).toFormat("ccc LLL d, HH:mm")} — {appointment.customerEmail}</p>
      ))}
    </section>

    <section>
      <h2>Request time off</h2>
      {actionData?.ok ? <p role="status">Request submitted.</p> : null}
      <Form method="post" className="bkn-form">
        <div className="bkn-field"><label htmlFor="startAt">From</label>
          <input id="startAt" name="startAt" type="date" required /></div>
        <div className="bkn-field"><label htmlFor="endAt">To</label>
          <input id="endAt" name="endAt" type="date" required /></div>
        <div className="bkn-field"><label htmlFor="reason">Reason (optional)</label>
          <input id="reason" name="reason" /></div>
        <button type="submit" disabled={navigation.state !== "idle"}>Submit request</button>
      </Form>
      {timeOff.map((request) => (
        <p key={request.id}>
          {DateTime.fromJSDate(request.startAt).toFormat("LLL d")}–{DateTime.fromJSDate(request.endAt).toFormat("LLL d")}: {request.status}
        </p>
      ))}
    </section>
  </main>;
}
