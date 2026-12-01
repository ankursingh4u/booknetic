import { DateTime } from "luxon";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { Page, Card, BlockStack, InlineStack, Text, Button, Badge, EmptyState } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";
import { getRawClient } from "../core/db/client.server";
import { logAccess } from "../modules/audit/access-log.server";
import { previewAvailability } from "../modules/scheduling/availability.server";
import { createAppointmentDirect, ReservationError } from "../modules/reservations/service.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db, session } = await requireWorkspace(request);
  const url = new URL(request.url);
  const offerings = await db.offering.findMany({ where: { active: true }, select: { id: true, title: true, siteId: true }, orderBy: { title: "asc" } });
  const offeringId = url.searchParams.get("offeringId") || offerings[0]?.id;

  let slots: Awaited<ReturnType<typeof previewAvailability>> = [];
  if (offeringId) {
    const now = DateTime.utc();
    slots = await previewAvailability(db, offeringId, now, now.plus({ days: 14 }), now, workspace.timezone ?? "UTC");
  }

  const upcoming = await db.appointment.findMany({
    where: { status: { in: ["PENDING", "CONFIRMED"] }, startAt: { gte: DateTime.utc().toJSDate() } },
    orderBy: { startAt: "asc" }, take: 25,
  });
  await logAccess(db, workspace.id, String(session.onlineAccessInfo?.associated_user.id ?? "merchant"), "view_bookings", upcoming.length);

  // Luxon DateTime instances don't survive the client data-loading boundary (only plain
  // JSON-serializable values do) — send ISO strings and let the component re-parse them.
  return {
    offerings, offeringId,
    slots: slots.slice(0, 20).map((slot) => ({ ...slot, startAt: slot.startAt.toISO()!, endAt: slot.endAt.toISO()! })),
    upcoming, timezone: workspace.timezone ?? "UTC",
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { db, workspace } = await requireWorkspace(request);
  const form = await request.formData();
  try {
    const offeringId = String(form.get("offeringId"));
    const offering = await db.offering.findFirst({ where: { id: offeringId } });
    if (!offering) throw new ReservationError("Offering not found");
    const [startAtIso, professionalId] = String(form.get("slot")).split("|");
    const startAt = new Date(startAtIso!);
    const endAt = new Date(startAt.getTime() + offering.durationMin * 60_000);

    await createAppointmentDirect(getRawClient(), workspace.id, {
      offeringId, professionalId: professionalId!, siteId: offering.siteId,
      startAt, endAt, quantity: 1, customerEmail: String(form.get("customerEmail")),
      customerName: String(form.get("customerName") || "") || undefined,
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof ReservationError) return { ok: false, error: error.message };
    throw error;
  }
}

export default function Bookings() {
  const { offerings, offeringId, slots, upcoming, timezone } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();

  return <Page title="Bookings">
    <BlockStack gap="400">
      {actionData && !actionData.ok ? <Card><Text as="p" tone="critical">{actionData.error}</Text></Card> : null}
      {actionData?.ok ? <Card><Text as="p" tone="success">Booked.</Text></Card> : null}

      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">New booking</Text>
          <Form method="get" className="bkn-form">
            <div className="bkn-field"><label htmlFor="offeringId">Offering</label>
              <select id="offeringId" name="offeringId" defaultValue={offeringId}>
                {offerings.map((o) => <option key={o.id as string} value={o.id as string}>{o.title as string}</option>)}
              </select></div>
            <InlineStack><Button submit>Load slots</Button></InlineStack>
          </Form>

          {slots.length === 0 ? <EmptyState heading="No open slots in the next 14 days" image=""><p /></EmptyState> : (
            <Form method="post" className="bkn-form">
              <input type="hidden" name="offeringId" value={offeringId ?? ""} />
              <div className="bkn-field"><label htmlFor="slot">Slot</label>
                <select id="slot" name="slot" required>
                  {slots.map((slot) => (
                    <option key={slot.startAt} value={`${slot.startAt}|${slot.professionalId ?? ""}`}>
                      {DateTime.fromISO(slot.startAt).setZone(timezone).toFormat("ccc LLL d, HH:mm")} ({slot.remaining} open)
                    </option>
                  ))}
                </select></div>
              <div className="bkn-form-grid">
                <div className="bkn-field"><label htmlFor="customerEmail">Customer email</label>
                  <input id="customerEmail" name="customerEmail" type="email" required /></div>
                <div className="bkn-field"><label htmlFor="customerName">Customer name</label>
                  <input id="customerName" name="customerName" /></div>
              </div>
              <InlineStack><Button submit variant="primary" loading={navigation.state !== "idle"}>Book</Button></InlineStack>
            </Form>
          )}
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="300">
          <InlineStack align="space-between" blockAlign="center">
            <Text as="h2" variant="headingMd">Upcoming appointments</Text>
            <Button url="/app/bookings.csv" external>Export CSV</Button>
          </InlineStack>
          {upcoming.length === 0 ? <Text as="p" tone="subdued">Nothing booked yet.</Text> : upcoming.map((appointment) => (
            <InlineStack key={appointment.id} align="space-between">
              <Text as="span">{DateTime.fromJSDate(appointment.startAt).setZone(timezone).toFormat("ccc LLL d, HH:mm")} — {appointment.customerEmail}</Text>
              <Badge tone={appointment.status === "CONFIRMED" ? "success" : undefined}>{appointment.status}</Badge>
            </InlineStack>
          ))}
        </BlockStack>
      </Card>
    </BlockStack>
  </Page>;
}
