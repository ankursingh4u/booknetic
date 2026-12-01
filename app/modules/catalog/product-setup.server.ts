import { createHash } from "node:crypto";
import { z } from "zod";
import { CatalogError } from "./offerings.server";
import { onlineStorePublication, type AdminGraphqlClient } from "./variant.server";

const inputSchema = z.object({
  shopId: z.string().min(1).max(100), serviceId: z.string().min(1).max(100),
  title: z.string().trim().min(1).max(160), description: z.string().max(2000).nullable().optional(),
  priceCents: z.number().int().min(1).max(999999999),
});
export type BookingProductInput = z.infer<typeof inputSchema>;

const productSchema = z.object({
  id: z.string().regex(/^gid:\/\/shopify\/Product\/\d+$/), handle: z.string(), status: z.string(),
  source: z.object({ value: z.string() }).nullable(),
  variants: z.object({
    nodes: z.array(z.object({
      id: z.string().regex(/^gid:\/\/shopify\/ProductVariant\/\d+$/), price: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
      inventoryItem: z.object({ requiresShipping: z.boolean(), tracked: z.boolean() }),
    })),
    pageInfo: z.object({ hasNextPage: z.boolean() }),
  }),
});
type BookingProduct = z.infer<typeof productSchema>;

const fragment = `id handle status source: metafield(namespace: "$app:booknetic", key: "offering_id") { value }
  variants(first: 2) { nodes { id price inventoryItem { requiresShipping tracked } } pageInfo { hasNextPage } }`;
const userErrors = z.array(z.object({ message: z.string() }));
const lookupSchema = z.object({ data: z.object({ products: z.object({ nodes: z.array(productSchema) }) }) });
const createSchema = z.object({ data: z.object({ productSet: z.object({ product: productSchema.nullable(), userErrors }) }) });
const publishSchema = z.object({ data: z.object({ publishablePublish: z.object({
  publishable: z.object({ publishedOnPublication: z.boolean() }).nullable(), userErrors,
}) }) });

export function productIdentity(shopId: string, offeringId: string) {
  const marker = createHash("sha256").update(JSON.stringify([shopId, offeringId])).digest("hex");
  return { marker, handle: "booknetic-" + marker };
}

/** A brand-new offering has no database id yet when its product is created, so the product's
 * identity is derived from a client-supplied creation key instead — stable across retries of the
 * same form submission, but distinct per actual new offering. */
export function newOfferingIdentity(shopId: string, creationKey: string) {
  z.string().uuid().parse(creationKey);
  z.string().min(1).max(100).parse(shopId);
  return "bkn_" + createHash("sha256").update(JSON.stringify([shopId, creationKey])).digest("hex");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

async function graphql<T>(admin: AdminGraphqlClient, query: string, variables: Record<string, unknown>, schema: z.ZodType<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new CatalogError("Shopify product setup timed out. Retry this form to recover the same product.")), 6000); });
    const response = await Promise.race([admin.graphql(query, { variables }), timeout]);
    const raw: unknown = await response.json();
    const parsed = schema.safeParse(raw);
    const errors = raw && typeof raw === "object" && "errors" in raw ? (raw as { errors?: unknown }).errors : undefined;
    if (!response.ok || !parsed.success || (Array.isArray(errors) && errors.length))
      throw new CatalogError("Shopify could not verify product setup. Check app product and publication permissions, then retry.");
    return parsed.data;
  } finally { if (timer) clearTimeout(timer); }
}

async function findProduct(admin: AdminGraphqlClient, handle: string) {
  const response = await graphql(admin, `query BookneticCreatedProduct($query: String!) { products(first: 2, query: $query) { nodes { ${fragment} } } }`,
    { query: "handle:" + handle }, lookupSchema);
  const exact = response.data.products.nodes.filter((item) => item.handle === handle);
  if (exact.length > 1) throw new CatalogError("Product setup returned more than one matching product. Contact support.");
  return exact[0] ?? null;
}

function requireOwnedProduct(product: BookingProduct, input: BookingProductInput) {
  const identity = productIdentity(input.shopId, input.serviceId);
  if (product.handle !== identity.handle || product.source?.value !== identity.marker)
    throw new CatalogError("This booking product handle belongs to another product. Choose an existing variant instead.");
  if (product.status !== "ACTIVE") throw new CatalogError("The previously created booking product must be active. Restore it in Shopify, then retry.");
  if (product.variants.nodes.length !== 1 || product.variants.pageInfo.hasNextPage)
    throw new CatalogError("The previously created booking product must have a single variant. Choose the intended existing variant instead.");
  const variant = product.variants.nodes[0]!;
  const [whole, fraction = ""] = variant.price.split(".");
  if (Number(whole) * 100 + Number(fraction.padEnd(2, "0")) !== input.priceCents)
    throw new CatalogError("The previously created product price changed. Match the offering price or select an existing variant.");
  if (variant.inventoryItem.requiresShipping || variant.inventoryItem.tracked)
    throw new CatalogError("The previously created product is configured for shipping or tracked inventory. Select an existing variant instead.");
  return { productId: product.id, variantId: variant.id, handle: product.handle };
}

/** Called only after authenticated merchant identity and local offering references are verified.
 * A deterministic upsert handle and app-owned marker recover creation after a lost response.
 * Existing products are inspected and reused; productSet is never called on a known product. */
export async function createBookingProduct(admin: AdminGraphqlClient, supplied: BookingProductInput) {
  const input = inputSchema.parse(supplied);
  const publicationId = await onlineStorePublication(admin);
  const identity = productIdentity(input.shopId, input.serviceId);
  let product = await findProduct(admin, identity.handle);
  if (!product) {
    try {
      const result = await graphql(admin, `mutation BookneticCreateBookingProduct($input: ProductSetInput!, $identifier: ProductSetIdentifiers!) {
        productSet(input: $input, identifier: $identifier, synchronous: true) { product { ${fragment} } userErrors { message } }
      }`, {
        identifier: { handle: identity.handle },
        input: {
          title: input.title, handle: identity.handle, status: "ACTIVE", productType: "Booknetic appointment",
          descriptionHtml: input.description ? "<p>" + escapeHtml(input.description).replace(/\r?\n/g, "<br>") + "</p>" : "",
          metafields: [{ namespace: "$app:booknetic", key: "offering_id", type: "single_line_text_field", value: identity.marker }],
          productOptions: [{ name: "Title", position: 1, values: [{ name: "Default Title" }] }],
          variants: [{ optionValues: [{ optionName: "Title", name: "Default Title" }],
            price: (input.priceCents / 100).toFixed(2), published: true, inventoryPolicy: "CONTINUE",
            inventoryItem: { requiresShipping: false, tracked: false } }],
        },
      }, createSchema);
      if (result.data.productSet.userErrors.length || !result.data.productSet.product)
        throw new CatalogError("Shopify could not create the booking product. " + (result.data.productSet.userErrors[0]?.message.slice(0, 500) ?? "Retry this form."));
      product = result.data.productSet.product;
    } catch (error) {
      // A timeout may follow a committed Shopify mutation; never create a random replacement.
      product = await findProduct(admin, identity.handle);
      if (!product) throw error instanceof CatalogError ? error : new CatalogError("Shopify product creation did not finish. Retry this form to recover the same product.");
    }
  }
  const output = requireOwnedProduct(product, input);
  try {
    const result = await graphql(admin, `mutation BookneticPublishBookingProduct($id: ID!, $publicationId: ID!) {
      publishablePublish(id: $id, input: { publicationId: $publicationId }) {
        publishable { publishedOnPublication(publicationId: $publicationId) } userErrors { message }
      }
    }`, { id: product.id, publicationId }, publishSchema);
    if (result.data.publishablePublish.userErrors.length || !result.data.publishablePublish.publishable?.publishedOnPublication)
      throw new Error("Product not published");
  } catch {
    throw new CatalogError("The booking product was created, but Online Store publishing did not finish. Retry this form; Booknetic will reuse the same product.");
  }
  return output;
}
