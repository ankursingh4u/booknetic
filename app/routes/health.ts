export function loader() {
  return Response.json({ status: "ok", app: "booknetic" }, { headers: { "Cache-Control": "no-store" } });
}
