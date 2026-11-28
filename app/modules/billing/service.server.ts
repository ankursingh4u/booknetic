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

/** Managed Pricing: plan names/prices/trials are configured in the Partner Dashboard. This just
 * reports whichever subscription is currently ACTIVE, including the free plan — callers decide
 * what "active" should gate (see syncBilling, which excludes the free plan from paid-gating). */
export async function fetchActiveSubscription(admin: AdminGraphqlClient): Promise<ActiveSubscription | null> {
  const response = await admin.graphql(ACTIVE_SUBSCRIPTIONS_QUERY);
  const body = (await response.json()) as {
    data?: { currentAppInstallation?: { activeSubscriptions?: ActiveSubscription[] } };
  };
  const subscriptions = body.data?.currentAppInstallation?.activeSubscriptions ?? [];
  return subscriptions.find((subscription) => subscription.status === "ACTIVE") ?? null;
}

export type BillingDbForSync = Pick<PrismaClient, "subscription">;

// Matches the public plans configured in the Partner Dashboard (Pricing > Public plans):
// free, standard, pro, pro-plus.
const FREE_PLAN_NAME = "free";

function planFromSubscriptionName(name: string | undefined): "FREE" | "STANDARD" | "PRO" | "PRO_PLUS" {
  switch (name?.toLowerCase()) {
    case "standard": return "STANDARD";
    case "pro": return "PRO";
    case "pro-plus": return "PRO_PLUS";
    default: return "FREE";
  }
}

/** "Active" here means "on a PAID plan" — the free plan is itself a Managed Pricing plan, so it
 * also appears as an ACTIVE subscription; without excluding it, every shop (even unpaid ones)
 * would pass a plain "has an active subscription" check. */
export async function syncBilling(db: BillingDbForSync, workspaceId: string, admin: AdminGraphqlClient) {
  const subscription = await fetchActiveSubscription(admin);
  const isPaid = Boolean(subscription) && subscription!.name.toLowerCase() !== FREE_PLAN_NAME;
  const data = { plan: planFromSubscriptionName(subscription?.name), status: subscription ? "ACTIVE" : "NONE" };
  await db.subscription.upsert({
    where: { workspaceId },
    create: { workspaceId, ...data },
    update: data,
  });
  return { active: isPaid, subscriptionName: subscription?.name ?? null };
}
