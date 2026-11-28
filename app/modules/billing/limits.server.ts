import { redirect } from "react-router";
import type { AdminGraphqlClient } from "./service.server";
import { syncBilling, type BillingDbForSync } from "./service.server";

const EXEMPT_PATHS = new Set(["/app/billing"]);

/** Off by default (BILLING_ENFORCEMENT env flag) until the user has Managed Pricing plans
 * configured in the Partner Dashboard — flipping it on is a deliberate, separate decision from
 * building the mechanism. The billing page itself is always exempt, or an unpaid shop could
 * never reach the page that lets them pay. */
export async function requireActivePlan(pathname: string, db: BillingDbForSync, workspaceId: string, admin: AdminGraphqlClient) {
  if (process.env.BILLING_ENFORCEMENT !== "true") return { active: true, subscriptionName: null };
  const result = await syncBilling(db, workspaceId, admin);
  if (!result.active && !EXEMPT_PATHS.has(pathname)) throw redirect("/app/billing");
  return result;
}
