export default [
  { index: true, file: "routes/_index.tsx" },
  { path: "auth/login", file: "routes/auth.login.tsx" },
  { path: "auth/*", file: "routes/auth.$.tsx" },
  { path: "health", file: "routes/health.ts" },
  { path: "app", file: "routes/app.tsx", children: [
    { index: true, file: "routes/app._index.tsx" },
    { path: "catalog", file: "routes/app.catalog.tsx" },
    { path: "schedules", file: "routes/app.schedules.tsx" },
    { path: "bookings", file: "routes/app.bookings.tsx" },
  ] },
];
