import { useEffect } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { Page, Card, BlockStack, Text, Badge, Button } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, billing } = await requireWorkspace(request);
  const appHandle = process.env.SHOPIFY_APP_HANDLE;
  const shopSlug = workspace.domain.replace(/\.myshopify\.com$/, "");
  const pricingUrl = appHandle ? `https://admin.shopify.com/store/${shopSlug}/charges/${appHandle}/pricing_plans` : null;
  return {
    enforced: process.env.BILLING_ENFORCEMENT === "true",
    active: billing.active,
    subscriptionName: billing.subscriptionName,
    pricingUrl,
  };
}

export default function Billing() {
  const { enforced, active, subscriptionName, pricingUrl } = useLoaderData<typeof loader>();

  // No plan yet: skip the manual click and send the merchant straight to Shopify's pricing
  // page. Navigating window.top (not this component's window) is required and works
  // cross-origin even though reading window.top is blocked, because it breaks out of the
  // embedded admin iframe instead of trying to load Shopify's page inside it.
  useEffect(() => {
    if (enforced && !active && pricingUrl) window.top!.location.href = pricingUrl;
  }, [enforced, active, pricingUrl]);

  return <Page title="Account and plan">
    <Card>
      <BlockStack gap="400">
        <Text as="h2" variant="headingMd">Current plan</Text>
        {enforced ? (
          <Badge tone={active ? "success" : "critical"}>{active ? (subscriptionName ?? "Active") : "No active plan"}</Badge>
        ) : (
          <Badge>Billing not enforced yet</Badge>
        )}
        <Text as="p">
          Plans are managed entirely by Shopify (Managed Pricing) — pick or change your plan on
          Shopify's own pricing page, not here.
        </Text>
        {pricingUrl ? <Button url={pricingUrl} external variant="primary">Manage plan on Shopify</Button>
          : <Text as="p" tone="subdued">Set SHOPIFY_APP_HANDLE once Managed Pricing is configured in the Partner Dashboard to enable this link.</Text>}
      </BlockStack>
    </Card>
  </Page>;
}
