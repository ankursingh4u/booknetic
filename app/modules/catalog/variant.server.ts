import { z } from "zod";
import { CatalogError } from "./offerings.server";

export interface AdminGraphqlClient {
  graphql(query: string, options?: { variables?: Record<string, unknown> }): Promise<{ ok: boolean; json(): Promise<unknown> }>;
}

const payload = z.object({ data: z.object({ productVariant: z.object({
  id: z.string(), publishedOnPublication: z.boolean(), price: z.string().regex(/^\d+(?:\.\d{1,2})?$/), product: z.object({ status: z.string() }),
}).nullable() }) });

/** Verifies an existing Shopify product variant before linking it to a paid offering: must be
 * the exact variant, on an active product, published to the Online Store, and priced to match
 * the offering — a drifted price would mean the customer is charged something else at checkout. */
export async function verifyBookingVariant(admin: AdminGraphqlClient, variantId: string, expectedCents: number) {
  const publicationId = await onlineStorePublication(admin);
  const response = await admin.graphql(
    "query BookneticVariant($id: ID!, $publicationId: ID!) { productVariant(id: $id) { id price publishedOnPublication(publicationId: $publicationId) product { status } } }",
    { variables: { id: variantId, publicationId } },
  );
  const raw: unknown = await response.json();
  const parsed = payload.safeParse(raw);
  const errors = raw && typeof raw === "object" && "errors" in raw ? (raw as { errors?: unknown }).errors : undefined;
  if (!response.ok || !parsed.success || (Array.isArray(errors) && errors.length)) throw new CatalogError("The store could not verify the booking product. Please try again.");
  const variant = parsed.data.data.productVariant;
  if (!variant || variant.id !== variantId || variant.product.status !== "ACTIVE") throw new CatalogError("Link an active Shopify product before accepting paid bookings.");
  if (!variant.publishedOnPublication) throw new CatalogError("Publish this Shopify product variant to the Online Store before accepting paid bookings.");
  const [whole, fraction = ""] = variant.price.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents !== expectedCents) throw new CatalogError("The Shopify product price and Events/Service price differ. Update the Events/Service before booking.");
}

const handlePayload = z.object({ data: z.object({ productVariant: z.object({ product: z.object({ handle: z.string() }) }).nullable() }) });

export async function productHandleForVariant(admin: AdminGraphqlClient, variantId: string): Promise<string | null> {
  const response = await admin.graphql("query BookneticProductHandle($id: ID!) { productVariant(id: $id) { product { handle } } }", { variables: { id: variantId } });
  const raw: unknown = await response.json();
  const parsed = handlePayload.safeParse(raw);
  const errors = raw && typeof raw === "object" && "errors" in raw ? (raw as { errors?: unknown }).errors : undefined;
  if (!response.ok || !parsed.success || (Array.isArray(errors) && errors.length) || !parsed.data.data.productVariant) return null;
  return parsed.data.data.productVariant.product.handle;
}

const publicationsSchema = z.object({ data: z.object({ publications: z.object({
  nodes: z.array(z.object({ id: z.string().regex(/^gid:\/\/shopify\/Publication\/\d+$/), channels: z.object({ nodes: z.array(z.object({ handle: z.string() })) }) })),
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
}) }) });

/** The Online Store sales channel's publication id — required to confirm a variant (or a newly
 * created product) is actually purchasable there, not just present in the catalog. */
export async function onlineStorePublication(admin: AdminGraphqlClient) {
  let after: string | null = null;
  for (let page = 0; page < 5; page++) {
    const response = await admin.graphql(
      "query BookneticOnlineStorePublication($after: String) { publications(first: 100, after: $after, catalogType: APP) { nodes { id channels(first: 5) { nodes { handle } } } pageInfo { hasNextPage endCursor } } }",
      { variables: { after } },
    );
    const raw: unknown = await response.json();
    const parsed = publicationsSchema.safeParse(raw);
    const errors = raw && typeof raw === "object" && "errors" in raw ? (raw as { errors?: unknown }).errors : undefined;
    if (!response.ok || !parsed.success || (Array.isArray(errors) && errors.length)) throw new CatalogError("Shopify could not list sales channels. Retry this form.");
    const found = parsed.data.data.publications.nodes.filter((item) => item.channels.nodes.some((channel) => channel.handle === "online_store"));
    if (found.length > 1) throw new CatalogError("The Online Store publication is ambiguous. Contact support before linking a product.");
    if (found[0]) return found[0].id;
    if (!parsed.data.data.publications.pageInfo.hasNextPage) break;
    const cursor = parsed.data.data.publications.pageInfo.endCursor;
    if (!cursor || cursor === after) break;
    after = cursor;
  }
  throw new CatalogError("Shopify's Online Store publication could not be found. Enable the Online Store sales channel, then retry.");
}
