import type { ActionFunctionArgs } from "react-router";
import type { PrismaClient } from "@prisma/client";
import { authenticate } from "../core/auth/shopify.server";
import { findWorkspaceIdentity, getRawClient } from "../core/db/client.server";
import { recordInboundEvent } from "../modules/hooks/dedupe.server";
import { processAppUninstalled, processOrderCancellation, processPaidOrder } from "../modules/hooks/orders.server";
import { processCustomersDataRequest, processCustomersRedact, processShopRedact } from "../modules/hooks/privacy.server";

const SUPPORTED_TOPICS = [
  "ORDERS_CREATE", "ORDERS_PAID", "ORDERS_CANCELLED", "REFUNDS_CREATE", "APP_UNINSTALLED",
  "CUSTOMERS_DATA_REQUEST", "CUSTOMERS_REDACT", "SHOP_REDACT",
];

export async function action({ request }: ActionFunctionArgs) {
  const { shop: domain, topic, webhookId, payload } = await authenticate.webhook(request);
  const workspace = await findWorkspaceIdentity(domain);
  if (!workspace) return new Response(null, { status: 200 });
  if (!webhookId) return new Response("Missing event identifier.", { status: 400 });
  const topicName = String(topic);
  if (!SUPPORTED_TOPICS.includes(topicName)) return new Response(null, { status: 200 });

  const client = getRawClient();
  const { isNew } = await recordInboundEvent(client, workspace.id, topicName, webhookId, payload);
  if (!isNew) return new Response(null, { status: 200 });

  // Acknowledge first so Shopify's retry budget isn't spent waiting on processing.
  processTopic(client, workspace.id, topicName, payload).catch((error) => {
    console.error("Booknetic webhook processing failed:", topicName, error);
  });
  return new Response(null, { status: 200 });
}

async function processTopic(client: PrismaClient, workspaceId: string, topic: string, payload: unknown) {
  switch (topic) {
    case "ORDERS_CREATE":
    case "ORDERS_PAID":
      return processPaidOrder(client, workspaceId, payload);
    case "ORDERS_CANCELLED":
      return processOrderCancellation(client, workspaceId, payload);
    case "APP_UNINSTALLED":
      return processAppUninstalled(client, workspaceId, new Date());
    case "CUSTOMERS_DATA_REQUEST":
      return processCustomersDataRequest(client, workspaceId, payload);
    case "CUSTOMERS_REDACT":
      return processCustomersRedact(client, workspaceId, payload);
    case "SHOP_REDACT":
      return processShopRedact(client, workspaceId);
    default:
      return undefined;
  }
}
