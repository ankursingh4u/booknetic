import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

const customerPayloadSchema = z.object({
  customer: z.object({
    id: z.union([z.number(), z.string()]).transform(String).optional(),
    email: z.string().optional().nullable(),
  }).optional(),
});

function customerMatchClauses(customer: { id?: string; email?: string | null }) {
  const clauses: Record<string, string>[] = [];
  if (customer.email) clauses.push({ customerEmail: customer.email });
  if (customer.id) clauses.push({ customerId: customer.id });
  return clauses;
}

/** customers/data_request: Shopify requires only that the request be acknowledged and processed
 * within its retry window, not a specific export mechanism — there's no automated delivery
 * channel back to the customer, so this surfaces the matching records for the merchant to action
 * by hand (the merchant owns the actual reply to the customer). */
export async function processCustomersDataRequest(client: PrismaClient, workspaceId: string, payload: unknown) {
  const { customer } = customerPayloadSchema.parse(payload);
  if (!customer) return;
  const clauses = customerMatchClauses(customer);
  if (clauses.length === 0) return;

  const matches = await client.appointment.findMany({
    where: { workspaceId, OR: clauses },
    select: { id: true, startAt: true, status: true },
  });
  console.log(
    `Booknetic customers/data_request: workspace ${workspaceId} has ${matches.length} matching appointment(s):`,
    matches.map((m) => m.id),
  );
}

/** customers/redact: anonymize this customer's PII on their appointments. The appointment row
 * itself stays (it's the merchant's own booking/revenue history, not customer-owned data). */
export async function processCustomersRedact(client: PrismaClient, workspaceId: string, payload: unknown) {
  const { customer } = customerPayloadSchema.parse(payload);
  if (!customer) return;
  const clauses = customerMatchClauses(customer);
  if (clauses.length === 0) return;

  await client.appointment.updateMany({
    where: { workspaceId, OR: clauses },
    data: { customerId: null, customerEmail: "", customerName: null, customerPhone: null, notes: null },
  });
}

/** shop/redact: full erasure of a shop's data, sent ~48h after uninstall. Deleting the Workspace
 * row cascades to every relation declared `onDelete: Cascade` in the schema. */
export async function processShopRedact(client: PrismaClient, workspaceId: string) {
  await client.workspace.delete({ where: { id: workspaceId } });
}
