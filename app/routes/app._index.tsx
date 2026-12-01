import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { Page, Card, BlockStack, InlineGrid, Text, Banner, Link as PolarisLink } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";
import { ensureDefaultSiteAndProfessional } from "../modules/catalog/bootstrap.server";
import { ensureDefaultMessageTemplates } from "../modules/comms/templates.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  await Promise.all([
    ensureDefaultSiteAndProfessional(db, workspace.id),
    ensureDefaultMessageTemplates(db, workspace.id),
  ]);
  const [offeringCount, professionalCount, upcomingCount] = await Promise.all([
    db.offering.count({ where: { active: true } }),
    db.professional.count(),
    db.appointment.count({ where: { status: { in: ["PENDING", "CONFIRMED"] } } }),
  ]);
  return { offeringCount, professionalCount, upcomingCount };
}

function StatCard({ label, value, url }: { label: string; value: number; url: string }) {
  return <Card>
    <BlockStack gap="200">
      <Text as="p" tone="subdued">{label}</Text>
      <Text as="p" variant="heading2xl">{value}</Text>
      <PolarisLink url={url}>View</PolarisLink>
    </BlockStack>
  </Card>;
}

export default function Dashboard() {
  const { offeringCount, professionalCount, upcomingCount } = useLoaderData<typeof loader>();
  const needsSetup = offeringCount === 0;

  return <Page title="Booknetic">
    <BlockStack gap="400">
      {needsSetup && <Banner tone="info" title="Let's get you set up"
        action={{ content: "Add your first service", url: "/app/catalog" }}>
        <p>Add at least one event or service so customers can start booking on your store.</p>
      </Banner>}
      <InlineGrid columns={{ xs: 1, sm: 3 }} gap="400">
        <StatCard label="Upcoming bookings" value={upcomingCount} url="/app/bookings" />
        <StatCard label="Events/Services" value={offeringCount} url="/app/catalog" />
        <StatCard label="Team members" value={professionalCount} url="/app/team" />
      </InlineGrid>
    </BlockStack>
  </Page>;
}
