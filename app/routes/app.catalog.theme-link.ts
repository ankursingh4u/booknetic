import { z } from "zod";
import type { LoaderFunctionArgs } from "react-router";
import { requireWorkspace } from "../core/auth/admin.server";
import { shopifyConfig } from "../core/auth/shopify.server";
import { productHandleForVariant } from "../modules/catalog/variant.server";
import { themeEditorUrl } from "../modules/catalog/theme-link";

const variantIdSchema = z.string().regex(/^gid:\/\/shopify\/ProductVariant\/\d+$/);

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await requireWorkspace(request);
  const variantId = variantIdSchema.parse(new URL(request.url).searchParams.get("variantId"));
  const handle = await productHandleForVariant(admin, variantId);
  if (!handle) throw new Response("Could not find the Shopify product linked to this Events/Service.", { status: 404 });
  return { url: themeEditorUrl(session.shop, shopifyConfig.apiKey, handle) };
}
