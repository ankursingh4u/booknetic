import { describe, expect, it, vi } from "vitest";
import { ensureDefaultSiteAndProfessional } from "./bootstrap.server";

function fakeDb(workspace: { timezone: string; domain: string; email: string | null }) {
  const sites: Record<string, unknown>[] = [];
  const professionals: Record<string, unknown>[] = [];
  const rules: Record<string, unknown>[] = [];
  return {
    sites, professionals, rules,
    workspace: { findUniqueOrThrow: vi.fn(async () => workspace) },
    site: {
      count: vi.fn(async () => sites.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, id: "site-1" };
        sites.push(row);
        return row;
      }),
      findFirst: vi.fn(async () => sites[0]),
    },
    professional: {
      count: vi.fn(async () => professionals.length),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, id: "pro-1" };
        professionals.push(row);
        return row;
      }),
      findMany: vi.fn(async () => professionals.map((row) => ({ id: row.id, timezone: row.timezone }))),
    },
    scheduleRule: {
      count: vi.fn(async () => rules.length),
      createMany: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => { rules.push(...data); }),
    },
  };
}

describe("ensureDefaultSiteAndProfessional", () => {
  it("creates a default site and professional with Mon–Fri 9–5 hours for a brand-new workspace", async () => {
    const db = fakeDb({ timezone: "America/New_York", domain: "test-shop.myshopify.com", email: null });

    await ensureDefaultSiteAndProfessional(db as never, "workspace-1");

    expect(db.sites).toHaveLength(1);
    expect(db.professionals).toHaveLength(1);
    expect(db.rules).toHaveLength(5);
    expect(db.rules.map((r) => r.weekday).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it("skips site/professional creation once both already exist, but still backfills missing hours", async () => {
    const db = fakeDb({ timezone: "UTC", domain: "test-shop.myshopify.com", email: null });
    db.sites.push({ id: "existing-site" });
    db.professionals.push({ id: "existing-pro", timezone: "UTC" });

    await ensureDefaultSiteAndProfessional(db as never, "workspace-1");

    expect(db.sites).toHaveLength(1);
    expect(db.professionals).toHaveLength(1);
    expect(db.rules).toHaveLength(5);
  });
});
