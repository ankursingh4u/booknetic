import { DateTime } from "luxon";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData, useNavigation } from "react-router";
import { Page, Card, BlockStack, InlineStack, Text, Button, EmptyState } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";
import { ensureDefaultSiteAndProfessional } from "../modules/catalog/bootstrap.server";
import { createScheduleRule, deleteScheduleRule, listScheduleRulesForProfessional } from "../modules/scheduling/rules.server";
import { previewAvailability } from "../modules/scheduling/availability.server";

const WEEKDAY_LABEL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  await ensureDefaultSiteAndProfessional(db, workspace.id);

  const url = new URL(request.url);
  const professionals = await db.professional.findMany({ where: { active: true }, select: { id: true, firstName: true, lastName: true, timezone: true }, orderBy: { firstName: "asc" } });
  const professionalId = url.searchParams.get("professionalId") || professionals[0]?.id;
  const rules = professionalId ? await listScheduleRulesForProfessional(db, professionalId) : [];

  const offerings = await db.offering.findMany({ where: { active: true }, select: { id: true, title: true }, orderBy: { title: "asc" } });
  const offeringId = url.searchParams.get("offeringId") || offerings[0]?.id;
  let upcomingSlots: Awaited<ReturnType<typeof previewAvailability>> = [];
  if (offeringId) {
    const now = DateTime.utc();
    upcomingSlots = await previewAvailability(db, offeringId, now, now.plus({ days: 7 }), now, workspace.timezone ?? "UTC");
  }

  // Luxon DateTime instances don't survive the client data-loading boundary (only plain
  // JSON-serializable values do) — send ISO strings and let the component re-parse them.
  return {
    professionals, professionalId, rules, offerings, offeringId,
    upcomingSlots: upcomingSlots.map((slot) => ({ ...slot, startAt: slot.startAt.toISO()!, endAt: slot.endAt.toISO()! })),
    timezone: workspace.timezone ?? "UTC",
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { db, workspace } = await requireWorkspace(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "create");
  if (intent === "delete") {
    await deleteScheduleRule(db, String(form.get("id")));
    return { ok: true };
  }
  await createScheduleRule(db, workspace.id, {
    professionalId: String(form.get("professionalId")),
    offeringId: null,
    weekday: Number(form.get("weekday")),
    startTime: String(form.get("startTime")),
    endTime: String(form.get("endTime")),
    timezone: String(form.get("timezone")),
  });
  return { ok: true };
}

export default function Schedules() {
  const { professionals, professionalId, rules, offerings, offeringId, upcomingSlots, timezone } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const professional = professionals.find((p) => p.id === professionalId);

  return <Page title="Availabilities">
    <BlockStack gap="400">
      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">Weekly hours</Text>
          <Form method="get" className="bkn-form">
            <div className="bkn-field"><label htmlFor="professionalId">Professional</label>
              <select id="professionalId" name="professionalId" defaultValue={professionalId}>
                {professionals.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`.trim()}</option>)}
              </select></div>
            <InlineStack><Button submit>View</Button></InlineStack>
          </Form>

          {rules.length === 0 ? <Text as="p" tone="subdued">No hours set yet for this professional.</Text> : rules.map((rule) => (
            <InlineStack key={rule.id as string} align="space-between">
              <Text as="span">{WEEKDAY_LABEL[rule.weekday as number]} {rule.startTime as string}–{rule.endTime as string} ({rule.timezone as string})</Text>
              <Form method="post"><input type="hidden" name="intent" value="delete" /><input type="hidden" name="id" value={rule.id as string} />
                <Button submit tone="critical">Remove</Button></Form>
            </InlineStack>
          ))}

          <Form method="post" className="bkn-form">
            <input type="hidden" name="professionalId" value={professionalId ?? ""} />
            <div className="bkn-form-grid">
              <div className="bkn-field"><label htmlFor="weekday">Day</label>
                <select id="weekday" name="weekday">
                  {WEEKDAY_LABEL.map((label, value) => <option key={value} value={value}>{label}</option>)}
                </select></div>
              <div className="bkn-field"><label htmlFor="startTime">Starts</label>
                <input id="startTime" type="time" name="startTime" defaultValue="09:00" required /></div>
              <div className="bkn-field"><label htmlFor="endTime">Ends</label>
                <input id="endTime" type="time" name="endTime" defaultValue="17:00" required /></div>
            </div>
            <input type="hidden" name="timezone" value={professional?.timezone ?? timezone} />
            <InlineStack><Button submit loading={navigation.state !== "idle"}>Add hours</Button></InlineStack>
          </Form>
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">Next 7 days — computed availability</Text>
          <Form method="get" className="bkn-form">
            <div className="bkn-field"><label htmlFor="offeringId">Offering</label>
              <select id="offeringId" name="offeringId" defaultValue={offeringId}>
                {offerings.map((o) => <option key={o.id as string} value={o.id as string}>{o.title as string}</option>)}
              </select></div>
            <InlineStack><Button submit>View</Button></InlineStack>
          </Form>
          {upcomingSlots.length === 0 ? <EmptyState heading="No slots in range" image="">
            <p>Add weekly hours above, or check back once an offering has hours.</p>
          </EmptyState> : <BlockStack gap="100">
            {upcomingSlots.slice(0, 30).map((slot) => (
              <Text as="p" key={slot.startAt}>
                {DateTime.fromISO(slot.startAt).setZone(timezone).toFormat("ccc LLL d, HH:mm")} ({slot.remaining} open)
              </Text>
            ))}
          </BlockStack>}
        </BlockStack>
      </Card>
    </BlockStack>
  </Page>;
}
