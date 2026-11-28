import type { LoaderFunctionArgs } from "react-router";
import { Page, Card, BlockStack, Text, Badge } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  const [siteCount, professionalCount, offeringCount] = await Promise.all([
    db.site.count(),
    db.professional.count(),
    db.offering.count(),
  ]);
  return { workspace, siteCount, professionalCount, offeringCount };
}

export default function Dashboard() {
  return <Page title="Welcome to Booknetic">
    <Card>
      <BlockStack gap="400">
        <Text as="h2" variant="headingMd">Your workspace is connected</Text>
        <Text as="p">
          This is the foundation phase: authentication, tenant isolation, and the branded
          admin shell. Catalog, scheduling, and booking land in the phases that follow.
        </Text>
        <Badge tone="success">Workspace isolated</Badge>
      </BlockStack>
    </Card>
  </Page>;
}
