import type { ReactNode } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Link, Outlet, useLoaderData, useRouteError } from "react-router";
import { AppProvider as ShopifyProvider } from "@shopify/shopify-app-react-router/react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider as PolarisProvider } from "@shopify/polaris";
import { NavMenu } from "@shopify/app-bridge-react";
import translations from "@shopify/polaris/locales/en.json";
import { requireWorkspace } from "../core/auth/admin.server";
import { shopifyConfig } from "../core/auth/shopify.server";

// Polaris links/buttons with a `url` otherwise render a plain <a>, which full-navigates the
// embedded iframe and drops Shopify's admin-frame params (shop/host/embedded/id_token). Routing
// through React Router keeps navigation client-side; external links still open in a new tab.
function EmbeddedLink({ url = "", external, target, children, ...rest }:
  { url?: string; external?: boolean; target?: string; children?: ReactNode } & Record<string, unknown>) {
  if (external || target === "_blank" || /^https?:\/\//.test(url)) {
    return <a href={url} target={target ?? "_blank"} rel="noopener noreferrer" {...rest}>{children}</a>;
  }
  return <Link to={url} {...rest}>{children}</Link>;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { workspace } = await requireWorkspace(request);
  return { apiKey: shopifyConfig.apiKey, workspace };
}
export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();
  return <ShopifyProvider embedded apiKey={apiKey}>
    <PolarisProvider i18n={translations} linkComponent={EmbeddedLink}>
      <NavMenu>
        <Link to="/app" rel="home">Home</Link>
        <Link to="/app/bookings">Bookings</Link>
        <Link to="/app/catalog">Events/Services</Link>
        <Link to="/app/schedules">Availabilities</Link>
        <Link to="/app/calendar">Calendar</Link>
        <Link to="/app/team">Team</Link>
        <Link to="/app/insights">Insights</Link>
        <Link to="/app/billing">Account and plan</Link>
      </NavMenu>
      <Outlet />
    </PolarisProvider>
  </ShopifyProvider>;
}
export function ErrorBoundary() {
  const error = useRouteError();
  console.error("Booknetic route error boundary:", error instanceof Error ? error.stack ?? error.message : error);
  return boundary.error(error);
}
export const headers: HeadersFunction = (args) => boundary.headers(args);
