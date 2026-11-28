import type { PrismaClient } from "@prisma/client";

export interface AdminGraphqlClient {
  graphql(query: string): Promise<{ json(): Promise<unknown> }>;
}

interface ActiveSubscription {
  name: string;
  status: string;
  test: boolean;
}

const ACTIVE_SUBSCRIPTIONS_QUERY = `#graphql
  query ActiveSubscriptions {
    currentAppInstallation {
      activeSubscriptions { name status test }
    }
  }
`;

/** Managed Pricing: plan names/prices/trials are configured in the Partner Dashboard, not here —
 * the app only needs to know whether the shop currently has an active paid subscription. */
export async function fetchActiveSubscription(admin: AdminGraphqlClient): Promise<ActiveSubscription | null> {
  const response = await admin.graphql(ACTIVE_SUBSCRIPTIONS_QUERY);
  const body = (await response.json()) as {
    data?: { currentAppInstallation?: { activeSubscriptions?: ActiveSubscription[] } };
  };
  const subscriptions = body.data?.currentAppInstallation?.activeSubscriptions ?? [];
  return subscriptions.find((subscription) => subscription.status === "ACTIVE") ?? null;
}

export type BillingDbForSync = Pick<PrismaClient, "subscription">;

export async function syncBilling(db: BillingDbForSync, workspaceId: string, admin: AdminGraphqlClient) {
  const active = await fetchActiveSubscription(admin);
  const data = { plan: (active ? "STANDARD" : "FREE") as "STANDARD" | "FREE", status: active ? "ACTIVE" : "NONE" };
  await db.subscription.upsert({
    where: { workspaceId },
    create: { workspaceId, ...data },
    update: data,
  });
  return { active: Boolean(active), subscriptionName: active?.name ?? null };
}
