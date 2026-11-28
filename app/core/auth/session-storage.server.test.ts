import { describe, expect, it, vi } from "vitest";
import { Session } from "@shopify/shopify-app-react-router/server";
import { ShopifySessionStorage } from "./session-storage.server";

function fakeTable() {
  const rows = new Map<string, Record<string, unknown>>();
  return {
    rows,
    upsert: vi.fn(async ({ where, create }: { where: { id: string }; create: Record<string, unknown> }) => {
      rows.set(where.id, create);
    }),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null),
    deleteMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
      for (const id of where.id.in) rows.delete(id);
    }),
    findMany: vi.fn(async ({ where }: { where: { shop: string } }) =>
      [...rows.values()].filter((row) => row.shop === where.shop)),
  };
}

describe("ShopifySessionStorage", () => {
  it("round-trips an offline session", async () => {
    const table = fakeTable();
    const storage = new ShopifySessionStorage(table as never);
    const session = new Session({
      id: "offline_booknetic.myshopify.com", shop: "booknetic.myshopify.com", state: "state-1",
      isOnline: false, accessToken: "shpat_token", scope: "read_orders",
    });

    await storage.storeSession(session);
    const restored = await storage.loadSession(session.id);

    expect(restored?.shop).toBe("booknetic.myshopify.com");
    expect(restored?.accessToken).toBe("shpat_token");
    expect(restored?.isOnline).toBe(false);
  });

  it("returns undefined for a session id that was never stored", async () => {
    const storage = new ShopifySessionStorage(fakeTable() as never);
    await expect(storage.loadSession("missing")).resolves.toBeUndefined();
  });

  it("deletes a session so a later load returns undefined", async () => {
    const table = fakeTable();
    const storage = new ShopifySessionStorage(table as never);
    const session = new Session({ id: "s1", shop: "a.myshopify.com", state: "x", isOnline: false, accessToken: "t" });
    await storage.storeSession(session);

    await storage.deleteSession("s1");

    await expect(storage.loadSession("s1")).resolves.toBeUndefined();
  });

  it("finds every session for a shop domain", async () => {
    const table = fakeTable();
    const storage = new ShopifySessionStorage(table as never);
    await storage.storeSession(new Session({ id: "s1", shop: "a.myshopify.com", state: "x", isOnline: false, accessToken: "t" }));
    await storage.storeSession(new Session({ id: "s2", shop: "a.myshopify.com", state: "y", isOnline: false, accessToken: "t2" }));
    await storage.storeSession(new Session({ id: "s3", shop: "b.myshopify.com", state: "z", isOnline: false, accessToken: "t3" }));

    const found = await storage.findSessionsByShop("a.myshopify.com");

    expect(found.map((row) => row.id).sort()).toEqual(["s1", "s2"]);
  });
});
