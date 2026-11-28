import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { shopFromSessionToken } from "../core/auth/session-token.server";
import { shopifyConfig } from "../core/auth/shopify.server";
import { findWorkspaceIdentity, getRawClient } from "../core/db/client.server";
import { createOAuthState } from "../modules/calendar/oauth-state.server";
import { googleOAuthConfig } from "../modules/calendar/config.server";

/** Reached via window.open(url, "_top") from app.calendar.tsx, NOT the embedded iframe — Google's
 * consent screen can't render inside it (X-Frame-Options). A top-level navigation has no `host`
 * param, so authenticate.admin would bounce it through an App Bridge redirect; the session token
 * is verified directly instead. */
export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const idToken = url.searchParams.get("id_token");
  if (!idToken) throw new Response("Missing session token.", { status: 400 });

  const shop = shopFromSessionToken(idToken, shopifyConfig.apiKey, shopifyConfig.apiSecretKey);
  const workspace = await findWorkspaceIdentity(shop);
  if (!workspace) throw new Response("Store is not connected.", { status: 404 });

  const professionalId = url.searchParams.get("professionalId") ?? undefined;
  const { id, nonce } = await createOAuthState(getRawClient(), workspace.id, professionalId);
  const { clientId } = googleOAuthConfig();

  const redirectUri = new URL("/auth/google/callback", shopifyConfig.appUrl).toString();
  const authorizeUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("scope", "https://www.googleapis.com/auth/calendar.events");
  authorizeUrl.searchParams.set("access_type", "offline");
  authorizeUrl.searchParams.set("prompt", "consent");
  authorizeUrl.searchParams.set("state", id);

  return redirect(authorizeUrl.toString(), {
    headers: { "Set-Cookie": `bkn_google_nonce=${nonce}; HttpOnly; Secure; SameSite=Lax; Max-Age=900; Path=/auth/google/callback` },
  });
}
