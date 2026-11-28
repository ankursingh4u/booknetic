import { DateTime } from "luxon";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { Page, Card, BlockStack, Text } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";
import { computeDailyMetrics } from "../modules/analytics/metrics.server";
import { recordDailySnapshot } from "../modules/analytics/snapshot.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  const timezone = workspace.timezone ?? "UTC";
  const today = DateTime.now().setZone(timezone).startOf("day");

  const days = await Promise.all(
    Array.from({ length: 7 }, async (_, index) => {
      const dayStart = today.minus({ days: index });
      const dayEnd = dayStart.plus({ days: 1 });
      const metrics = await computeDailyMetrics(db, dayStart.toUTC().toJSDate(), dayEnd.toUTC().toJSDate());
      await recordDailySnapshot(db, workspace.id, dayStart.toUTC().toJSDate(), metrics);
      return { date: dayStart.toFormat("ccc LLL d"), metrics };
    }),
  );

  return { days };
}

export default function Insights() {
  const { days } = useLoaderData<typeof loader>();
  return <Page title="Insights">
    <BlockStack gap="400">
      {days.map(({ date, metrics }) => (
        <Card key={date}>
          <BlockStack gap="200">
            <Text as="h2" variant="headingMd">{date}</Text>
            <Text as="p">
              {metrics.confirmedCount} confirmed · {metrics.cancelledCount} cancelled · {metrics.noShowCount} no-show
              · ${(metrics.revenueCents / 100).toFixed(2)} revenue
            </Text>
            {metrics.busiestOfferingTitle ? <Text as="p" tone="subdued">Busiest: {metrics.busiestOfferingTitle}</Text> : null}
          </BlockStack>
        </Card>
      ))}
    </BlockStack>
  </Page>;
}
