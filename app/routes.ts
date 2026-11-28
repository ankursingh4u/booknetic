export default [
  { index: true, file: "routes/_index.tsx" },
  { path: "auth/login", file: "routes/auth.login.tsx" },
  { path: "auth/*", file: "routes/auth.$.tsx" },
  { path: "webhooks/*", file: "routes/webhooks.ts" },
  { path: "proxy/:endpoint", file: "routes/proxy.ts" },
  { path: "booking/:token", file: "routes/booking-portal.tsx" },
  { path: "team", file: "routes/team.tsx" },
  { path: "team/login", file: "routes/team.login.tsx" },
  { path: "team/invite/:token", file: "routes/team.invite.$token.tsx" },
  { path: "health", file: "routes/health.ts" },
  { path: "app", file: "routes/app.tsx", children: [
    { index: true, file: "routes/app._index.tsx" },
    { path: "catalog", file: "routes/app.catalog.tsx" },
    { path: "schedules", file: "routes/app.schedules.tsx" },
    { path: "bookings", file: "routes/app.bookings.tsx" },
    { path: "team", file: "routes/app.team.tsx" },
  ] },
];
