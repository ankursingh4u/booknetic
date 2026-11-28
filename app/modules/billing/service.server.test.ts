import { describe, expect, it, vi } from "vitest";
import { fetchActiveSubscription, syncBilling } from "./service.server";

function fakeAdmin(subscriptions: { name: string; status: string; test: boolean }[]) {
  return {
    graphql: vi.fn(async () => ({
      json: async () => ({ data: { currentAppInstallation: { activeSubscriptions: subscriptions } } }),
    })),
  };
}

describe("fetchActiveSubscription", () => {
  it("returns the active subscription when one exists", async () => {
    const admin = fakeAdmin([{ name: "Pro", status: "ACTIVE", test: false }]);
    const subscription = await fetchActiveSubscription(admin as never);
    expect(subscription).toEqual({ name: "Pro", status: "ACTIVE", test: false });
  });

  it("returns null when there are no active subscriptions", async () => {
    const admin = fakeAdmin([]);
    expect(await fetchActiveSubscription(admin as never)).toBeNull();
  });

  it("ignores a subscription that isn't ACTIVE", async () => {
    const admin = fakeAdmin([{ name: "Pro", status: "CANCELLED", test: false }]);
    expect(await fetchActiveSubscription(admin as never)).toBeNull();
  });
});

describe("syncBilling", () => {
  it("records an active paid plan", async () => {
    const admin = fakeAdmin([{ name: "Pro", status: "ACTIVE", test: false }]);
    const upsert = vi.fn(async ({ create }: { create: Record<string, unknown> }) => create);
    const db = { subscription: { upsert } };

    const result = await syncBilling(db as never, "workspace-1", admin as never);

    expect(result.active).toBe(true);
    expect(result.subscriptionName).toBe("Pro");
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId: "workspace-1" } }));
  });

  it("records no active plan when there isn't one", async () => {
    const admin = fakeAdmin([]);
    const upsert = vi.fn(async ({ create }: { create: Record<string, unknown> }) => create);
    const db = { subscription: { upsert } };

    const result = await syncBilling(db as never, "workspace-1", admin as never);

    expect(result.active).toBe(false);
    expect(result.subscriptionName).toBeNull();
  });

  it("does not treat the free Managed Pricing plan as a paid, active subscription", async () => {
    const admin = fakeAdmin([{ name: "free", status: "ACTIVE", test: false }]);
    const upsert = vi.fn(async ({ create }: { create: Record<string, unknown> }) => create);
    const db = { subscription: { upsert } };

    const result = await syncBilling(db as never, "workspace-1", admin as never);

    expect(result.active).toBe(false);
    expect(result.subscriptionName).toBe("free");
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ plan: "FREE" }) }));
  });

  it("maps each public plan name to its Plan enum value", async () => {
    const db = { subscription: { upsert: vi.fn(async ({ create }: { create: Record<string, unknown> }) => create) } };
    for (const [name, expected] of [["standard", "STANDARD"], ["pro", "PRO"], ["pro-plus", "PRO_PLUS"]] as const) {
      const admin = fakeAdmin([{ name, status: "ACTIVE", test: false }]);
      const result = await syncBilling(db as never, "workspace-1", admin as never);
      expect(result.active).toBe(true);
      expect(db.subscription.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ create: expect.objectContaining({ plan: expected }) }));
    }
  });
});
