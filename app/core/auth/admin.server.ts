import { authenticate } from "./shopify.server";
import { findWorkspaceIdentity, getWorkspaceDatabase } from "../db/client.server";
import { requireActivePlan } from "../../modules/billing/limits.server";

export async function requireWorkspace(request: Request) {
  const context = await authenticate.admin(request);
  const workspace = await findWorkspaceIdentity(context.session.shop);
  if (!workspace) throw new Response("Your store setup could not be completed. Please reopen Booknetic from Shopify.", { status: 503 });
  const db = getWorkspaceDatabase(workspace.id);
  const url = new URL(request.url);
  const billing = await requireActivePlan(url.pathname, db, workspace.id, context.admin, url.search);
  return { ...context, workspace, db, billing };
}
