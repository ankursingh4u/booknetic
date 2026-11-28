import type { LoaderFunctionArgs } from "react-router";
import { Page, Card, BlockStack, Text, Badge } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";
import { ensureDefaultSiteAndProfessional } from "../modules/catalog/bootstrap.server";
import { ensureDefaultMessageTemplates } from "../modules/comms/templates.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  await Promise.all([
    ensureDefaultSiteAndProfessional(db, workspace.id),
    ensureDefaultMessageTemplates(db, workspace.id),
  ]);
  const [siteCount, professionalCount, offeringCount, upcomingCount] = await Promise.all([
    db.site.count(),
    db.professional.count(),
    db.offering.count(),
    db.appointment.count({ where: { status: { in: ["PENDING", "CONFIRMED"] } } }),
  ]);
  return { workspace, siteCount, professionalCount, offeringCount, upcomingCount };
}

export default function Dashboard() {
  return <Page title="Welcome to Booknetic">
    <Card>
      <BlockStack gap="400">
        <Text as="h2" variant="headingMd">Your workspace is connected</Text>
        <Text as="p">
          Catalog, scheduling, race-safe bookings, webhooks, the storefront widget, and
          customer notifications are all wired up. Staff scheduling, calendar sync, and
          billing land in the phases that follow.
        </Text>
        <Badge tone="success">Workspace isolated</Badge>
      </BlockStack>
    </Card>
  </Page>;
}
