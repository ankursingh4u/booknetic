import { redirect } from "react-router";
import type { AdminGraphqlClient } from "./service.server";
import { syncBilling, type BillingDbForSync } from "./service.server";

const EXEMPT_PATHS = new Set(["/app/billing"]);

/** Off by default (BILLING_ENFORCEMENT env flag) until the user has Managed Pricing plans
 * configured in the Partner Dashboard — flipping it on is a deliberate, separate decision from
 * building the mechanism. The billing page itself is always exempt, or an unpaid shop could
 * never reach the page that lets them pay. Fails open: this check runs on every admin request,
 * so an Admin API hiccup must never 500 the whole admin out from under a paying merchant. */
export async function requireActivePlan(pathname: string, db: BillingDbForSync, workspaceId: string, admin: AdminGraphqlClient, search = "") {
  if (process.env.BILLING_ENFORCEMENT !== "true") return { active: true, subscriptionName: null };

  let result: { active: boolean; subscriptionName: string | null };
  try {
    result = await syncBilling(db, workspaceId, admin);
  } catch (error) {
    console.error("Booknetic billing check failed; allowing access:", error);
    return { active: true, subscriptionName: null };
  }

  if (!result.active && !EXEMPT_PATHS.has(pathname)) throw redirect("/app/billing" + search);
  return result;
}
