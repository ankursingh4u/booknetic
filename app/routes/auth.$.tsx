import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../core/auth/shopify.server";
export async function loader({ request }: LoaderFunctionArgs) {
  await authenticate.admin(request);
  return null;
}
