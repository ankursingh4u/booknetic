import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requireActivePlan } from "./limits.server";

function fakeAdmin(active: boolean) {
  return {
    graphql: vi.fn(async () => ({
      json: async () => ({
        data: { currentAppInstallation: { activeSubscriptions: active ? [{ name: "Pro", status: "ACTIVE", test: false }] : [] } },
      }),
    })),
  };
}

function fakeDb() {
  return { subscription: { upsert: vi.fn(async ({ create }: { create: unknown }) => create) } };
}

describe("requireActivePlan", () => {
  const originalFlag = process.env.BILLING_ENFORCEMENT;
  beforeEach(() => { process.env.BILLING_ENFORCEMENT = "true"; });
  afterEach(() => { process.env.BILLING_ENFORCEMENT = originalFlag; });

  it("is a no-op (skipped entirely) when enforcement is off", async () => {
    process.env.BILLING_ENFORCEMENT = "false";
    const db = fakeDb();
    const result = await requireActivePlan("/app/catalog", db as never, "workspace-1", fakeAdmin(false) as never);
    expect(result.active).toBe(true);
    expect(db.subscription.upsert).not.toHaveBeenCalled();
  });

  it("allows an active-plan shop through", async () => {
    const db = fakeDb();
    const result = await requireActivePlan("/app/catalog", db as never, "workspace-1", fakeAdmin(true) as never);
    expect(result.active).toBe(true);
  });

  it("redirects an unpaid shop to the billing page", async () => {
    const db = fakeDb();
    await expect(requireActivePlan("/app/catalog", db as never, "workspace-1", fakeAdmin(false) as never))
      .rejects.toMatchObject({ status: 302 });
  });

  it("preserves the shop/host query string when redirecting to billing", async () => {
    const db = fakeDb();
    try {
      await requireActivePlan("/app/catalog", db as never, "workspace-1", fakeAdmin(false) as never, "?shop=test.myshopify.com&host=abc");
      expect.unreachable("expected a redirect to be thrown");
    } catch (response) {
      expect((response as Response).headers.get("Location")).toBe("/app/billing?shop=test.myshopify.com&host=abc");
    }
  });

  it("never redirects while already on the billing page, to avoid a loop", async () => {
    const db = fakeDb();
    const result = await requireActivePlan("/app/billing", db as never, "workspace-1", fakeAdmin(false) as never);
    expect(result.active).toBe(false);
  });

  it("fails open — a billing-check error never blocks the merchant out of their own admin", async () => {
    const db = fakeDb();
    const brokenAdmin = { graphql: vi.fn(async () => { throw new Error("Admin API unavailable"); }) };
    const result = await requireActivePlan("/app/catalog", db as never, "workspace-1", brokenAdmin as never);
    expect(result.active).toBe(true);
  });
});
