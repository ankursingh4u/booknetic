import type { LoaderFunctionArgs } from "react-router";
import { Link, redirect } from "react-router";
export function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  if (url.searchParams.has("shop")) return redirect("/app" + url.search);
  return null;
}
export default function Index() {
  return <main className="bkn-login"><section className="bkn-login-card">
    <p className="bkn-eyebrow">Booknetic</p>
    <h1>Appointments, organized</h1>
    <p>Turn Shopify products into bookable offerings and keep every appointment in one place.</p>
    <Link className="bkn-primary-link" to="/auth/login">Connect your store</Link>
  </section></main>;
}
