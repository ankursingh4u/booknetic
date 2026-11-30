import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

const customerPayloadSchema = z.object({
  customer: z.object({
    id: z.union([z.number(), z.string()]).transform(String).optional(),
    email: z.string().optional().nullable(),
  }).optional(),
});

/** customerEmail is encrypted at rest (see app/core/crypto/pii-extension.server.ts), so it can't
 * be matched in a SQL WHERE clause — this loads the workspace's appointments (Prisma decrypts
 * customerEmail transparently on the way out) and matches in application code instead. customerId
 * is not encrypted and could in principle be matched in SQL, but a single pass covers both. */
async function findMatchingAppointments(client: PrismaClient, workspaceId: string, customer: { id?: string; email?: string | null }) {
  const candidates = await client.appointment.findMany({
    where: { workspaceId },
    select: { id: true, customerId: true, customerEmail: true, startAt: true, status: true },
  });
  return candidates.filter((a) =>
    (customer.email && a.customerEmail === customer.email) || (customer.id && a.customerId === customer.id));
}

/** customers/data_request: Shopify requires only that the request be acknowledged and processed
 * within its retry window, not a specific export mechanism — there's no automated delivery
 * channel back to the customer, so this surfaces the matching records for the merchant to action
 * by hand (the merchant owns the actual reply to the customer). */
export async function processCustomersDataRequest(client: PrismaClient, workspaceId: string, payload: unknown) {
  const { customer } = customerPayloadSchema.parse(payload);
  if (!customer) return;
  if (!customer.email && !customer.id) return;

  const matches = await findMatchingAppointments(client, workspaceId, customer);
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
  if (!customer.email && !customer.id) return;

  const matches = await findMatchingAppointments(client, workspaceId, customer);
  if (matches.length === 0) return;

  await client.appointment.updateMany({
    where: { workspaceId, id: { in: matches.map((m) => m.id) } },
    data: { customerId: null, customerEmail: "", customerName: null, customerPhone: null, notes: null },
  });
}

/** shop/redact: full erasure of a shop's data, sent ~48h after uninstall. Deleting the Workspace
 * row cascades to every relation declared `onDelete: Cascade` in the schema. */
export async function processShopRedact(client: PrismaClient, workspaceId: string) {
  await client.workspace.delete({ where: { id: workspaceId } });
}
