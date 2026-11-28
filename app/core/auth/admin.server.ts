import { authenticate } from "./shopify.server";
import { findWorkspaceIdentity, getWorkspaceDatabase } from "../db/client.server";

export async function requireWorkspace(request: Request) {
  const context = await authenticate.admin(request);
  const workspace = await findWorkspaceIdentity(context.session.shop);
  if (!workspace) throw new Response("Your store setup could not be completed. Please reopen Booknetic from Shopify.", { status: 503 });
  return { ...context, workspace, db: getWorkspaceDatabase(workspace.id) };
}
