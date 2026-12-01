import { DateTime } from "luxon";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { Page, Card, BlockStack, InlineStack, Text, Button, Badge } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";
import { createInviteToken } from "../modules/roster/invite.server";
import { setTimeOffStatus } from "../modules/roster/time-off.server";
import { createProfessional } from "../modules/roster/professionals.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  const [professionals, seats, pendingTimeOff, sites] = await Promise.all([
    db.professional.findMany({ where: { active: true }, orderBy: { firstName: "asc" } }),
    db.rosterSeat.findMany(),
    db.leaveRequest.findMany({ where: { status: "PENDING" } }),
    db.site.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const seatByProfessional = new Map(seats.map((seat) => [seat.professionalId, seat]));
  return {
    workspaceDomain: workspace.domain,
    workspaceTimezone: workspace.timezone,
    professionals: professionals.map((p) => ({ ...p, seat: seatByProfessional.get(p.id) ?? null })),
    pendingTimeOff,
    sites,
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  const form = await request.formData();
  const intent = String(form.get("intent"));
  if (intent === "create") {
    try {
      await createProfessional(db, workspace.id, {
        firstName: String(form.get("firstName") ?? ""),
        lastName: String(form.get("lastName") ?? ""),
        email: String(form.get("email") ?? ""),
        phone: String(form.get("phone") ?? "") || undefined,
        timezone: String(form.get("timezone") ?? workspace.timezone),
        siteIds: form.getAll("siteIds").map(String),
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Could not add that team member." };
    }
  }
  if (intent === "invite") {
    const professionalId = String(form.get("professionalId"));
    const email = String(form.get("email"));
    const token = await createInviteToken(db, workspace.id, professionalId, email);
    return { ok: true, inviteUrl: `https://${new URL(request.url).host}/team/invite/${token}` };
  }
  if (intent === "approve" || intent === "reject") {
    await setTimeOffStatus(db, String(form.get("id")), intent === "approve" ? "APPROVED" : "REJECTED");
    return { ok: true };
  }
  return { ok: false };
}

export default function Team() {
  const { professionals, pendingTimeOff, sites, workspaceTimezone } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();

  return <Page title="Team">
    <BlockStack gap="400">
      {actionData && !actionData.ok && actionData.error ? <Card><Text as="p" tone="critical">{actionData.error}</Text></Card> : null}
      {actionData?.ok && actionData.inviteUrl ? <Card>
        <Text as="p">Invite link (share with the professional): <code>{actionData.inviteUrl}</code></Text>
      </Card> : null}

      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">Add a team member</Text>
          <Form method="post" className="bkn-form" key={professionals.length}>
            <input type="hidden" name="intent" value="create" />
            <div className="bkn-form-grid">
              <div className="bkn-field"><label htmlFor="firstName">First name</label>
                <input id="firstName" name="firstName" required /></div>
              <div className="bkn-field"><label htmlFor="lastName">Last name</label>
                <input id="lastName" name="lastName" /></div>
              <div className="bkn-field"><label htmlFor="email">Email</label>
                <input id="email" name="email" type="email" required /></div>
              <div className="bkn-field"><label htmlFor="phone">Phone (optional)</label>
                <input id="phone" name="phone" type="tel" /></div>
              <div className="bkn-field"><label htmlFor="timezone">Timezone</label>
                <input id="timezone" name="timezone" defaultValue={workspaceTimezone} required /></div>
              <div className="bkn-field"><label htmlFor="siteIds">Site</label>
                <select id="siteIds" name="siteIds" defaultValue={sites[0]?.id} required>
                  {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
                </select></div>
            </div>
            <InlineStack><Button submit variant="primary" loading={navigation.state !== "idle"}>Add team member</Button></InlineStack>
          </Form>
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">Professionals</Text>
          {professionals.map((professional) => (
            <BlockStack key={professional.id} gap="200">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="span" fontWeight="semibold">{professional.firstName} {professional.lastName}</Text>
                <Badge tone={professional.seat?.active ? "success" : undefined}>{professional.seat?.active ? "Active" : "Not invited"}</Badge>
              </InlineStack>
              <Form method="post">
                <input type="hidden" name="intent" value="invite" />
                <input type="hidden" name="professionalId" value={professional.id} />
                <input type="hidden" name="email" value={professional.email} />
                <Button submit loading={navigation.state !== "idle"}>{professional.seat ? "Resend invite" : "Send invite"}</Button>
              </Form>
            </BlockStack>
          ))}
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="300">
          <Text as="h2" variant="headingMd">Pending time-off requests</Text>
          {pendingTimeOff.length === 0 ? <Text as="p" tone="subdued">Nothing pending.</Text> : pendingTimeOff.map((request) => (
            <InlineStack key={request.id} align="space-between">
              <Text as="span">{DateTime.fromJSDate(request.startAt).toFormat("LLL d")}–{DateTime.fromJSDate(request.endAt).toFormat("LLL d")} {request.reason ? `— ${request.reason}` : ""}</Text>
              <InlineStack gap="200">
                <Form method="post"><input type="hidden" name="intent" value="approve" /><input type="hidden" name="id" value={request.id} /><Button submit>Approve</Button></Form>
                <Form method="post"><input type="hidden" name="intent" value="reject" /><input type="hidden" name="id" value={request.id} /><Button submit tone="critical">Reject</Button></Form>
              </InlineStack>
            </InlineStack>
          ))}
        </BlockStack>
      </Card>
    </BlockStack>
  </Page>;
}
