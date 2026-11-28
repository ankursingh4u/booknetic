import { DateTime } from "luxon";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";
import { Page, Card, BlockStack, InlineStack, Text, Button, Badge } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";
import { createInviteToken } from "../modules/roster/invite.server";
import { setTimeOffStatus } from "../modules/roster/time-off.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  const [professionals, seats, pendingTimeOff] = await Promise.all([
    db.professional.findMany({ where: { active: true }, orderBy: { firstName: "asc" } }),
    db.rosterSeat.findMany(),
    db.leaveRequest.findMany({ where: { status: "PENDING" } }),
  ]);
  const seatByProfessional = new Map(seats.map((seat) => [seat.professionalId, seat]));
  return {
    workspaceDomain: workspace.domain,
    professionals: professionals.map((p) => ({ ...p, seat: seatByProfessional.get(p.id) ?? null })),
    pendingTimeOff,
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  const form = await request.formData();
  const intent = String(form.get("intent"));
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
  const { professionals, pendingTimeOff } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();

  return <Page title="Team">
    <BlockStack gap="400">
      {actionData?.ok && actionData.inviteUrl ? <Card>
        <Text as="p">Invite link (share with the professional): <code>{actionData.inviteUrl}</code></Text>
      </Card> : null}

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
