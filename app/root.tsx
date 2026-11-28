import type { HeadersFunction, LinksFunction } from "react-router";
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useNavigation, useRouteError, isRouteErrorResponse } from "react-router";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
import styles from "./styles/app.css?url";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: polarisStyles },
  { rel: "stylesheet", href: styles },
];

// Client-side navigations and fetcher calls go through a .data request that
// bypasses entry.server.tsx's no-store header entirely; setting it here covers
// every route response (document or .data) so the embedded iframe never caches
// a stale screen after a deploy.
export const headers: HeadersFunction = () => ({ "Cache-Control": "no-store" });

export default function Root() {
  const navigation = useNavigation();
  return <html lang="en"><head>
    <meta charSet="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <Meta /><Links />
  </head><body>
    <div id="booknetic-admin"><Outlet /></div>
    <div className="bkn-status" role="status" aria-live="polite">
      {navigation.state !== "idle" ? "Loading…" : ""}
    </div>
    <ScrollRestoration /><Scripts />
  </body></html>;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const message = isRouteErrorResponse(error) && status < 500 && typeof error.data === "string" ? error.data : "Booknetic could not complete this request. Please try again.";
  return <html lang="en"><head><meta charSet="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><Meta /><Links /></head><body>
    <main id="booknetic-admin" className="bkn-login"><section className="bkn-login-card"><h1>{status === 404 ? "Page not found" : "Unable to continue"}</h1><p role="alert">{message}</p><a className="bkn-primary-link" href="/app">Open Booknetic</a></section></main><Scripts />
  </body></html>;
}
