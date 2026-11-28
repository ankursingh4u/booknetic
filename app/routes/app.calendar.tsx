import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { Page, Card, BlockStack, Text, Badge, Button } from "@shopify/polaris";
import { requireWorkspace } from "../core/auth/admin.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace, db } = await requireWorkspace(request);
  // Only the connection flag and any error leave this route — the refresh token itself is
  // never selected here, let alone serialized into loader data sent to the browser.
  const status = await db.workspace.findFirst({
    where: { id: workspace.id },
    select: { googleRefreshToken: true, googleSyncError: true },
  });
  return {
    connected: Boolean(status?.googleRefreshToken),
    syncError: status?.googleSyncError ?? null,
  };
}

// Google's consent screen can't render inside the embedded admin iframe (X-Frame-Options), so
// this must be a true top-level navigation carrying a fresh App Bridge session token — not a
// client-side fetch or an in-iframe redirect.
function connectToGoogle() {
  const shopifyGlobal = (window as unknown as { shopify?: { idToken(): Promise<string> } }).shopify;
  if (!shopifyGlobal) return;
  shopifyGlobal.idToken().then((idToken) => {
    window.open(`/auth/google/start?id_token=${encodeURIComponent(idToken)}`, "_top");
  });
}

export default function Calendar() {
  const { connected, syncError } = useLoaderData<typeof loader>();
  return <Page title="Calendar">
    <Card>
      <BlockStack gap="400">
        <Text as="h2" variant="headingMd">Google Calendar</Text>
        <Badge tone={connected ? "success" : undefined}>{connected ? "Connected" : "Not connected"}</Badge>
        {syncError ? <Text as="p" tone="critical">Last sync error: {syncError}</Text> : null}
        <Text as="p">
          Connect a shop-wide Google Calendar so confirmed appointments appear there automatically.
          Calendar sync never blocks a booking — if it fails, the booking still succeeds and the
          error shows here.
        </Text>
        <Button onClick={connectToGoogle}>{connected ? "Reconnect" : "Connect Google Calendar"}</Button>
      </BlockStack>
    </Card>
  </Page>;
}
