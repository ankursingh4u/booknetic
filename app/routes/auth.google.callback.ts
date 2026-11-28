import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { shopifyConfig } from "../core/auth/shopify.server";
import { getRawClient } from "../core/db/client.server";
import { exchangeCodeForTokens } from "../modules/calendar/client.server";
import { googleOAuthConfig } from "../modules/calendar/config.server";
import { consumeOAuthState } from "../modules/calendar/oauth-state.server";

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

/** Authorized entirely by the OAuth state row + the first-party nonce cookie set in
 * auth.google.start.tsx — there's no App Bridge session here, since this is Google's own
 * redirect landing back on our domain, outside the embedded admin. */
export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const stateId = url.searchParams.get("state");
  const nonce = readCookie(request, "bkn_google_nonce");
  if (!code || !stateId || !nonce) throw new Response("Invalid Google OAuth callback.", { status: 400 });

  const client = getRawClient();
  const state = await consumeOAuthState(client, stateId, nonce);
  if (!state) throw new Response("This connection link has expired. Please try again.", { status: 400 });

  const { clientId, clientSecret } = googleOAuthConfig();
  const redirectUri = new URL("/auth/google/callback", shopifyConfig.appUrl).toString();

  try {
    const tokens = await exchangeCodeForTokens(code, redirectUri, clientId, clientSecret);
    await client.workspace.update({
      where: { id: state.workspaceId },
      data: { googleRefreshToken: tokens.refreshToken ?? null, googleCalendarId: "primary", googleSyncError: null },
    });
  } catch (error) {
    await client.workspace.update({
      where: { id: state.workspaceId },
      data: { googleSyncError: error instanceof Error ? error.message : String(error) },
    });
  }

  return redirect("/app/calendar", { headers: { "Set-Cookie": "bkn_google_nonce=; Max-Age=0; Path=/auth/google/callback" } });
}
