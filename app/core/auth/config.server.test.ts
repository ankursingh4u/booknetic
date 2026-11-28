import { describe, expect, it } from "vitest";
import { readShopifyConfig } from "./config.server";

const validEnv = {
  SHOPIFY_API_KEY: "a77f681a1b6d47085b1a743737f34976",
  SHOPIFY_API_SECRET: "shpss_test",
  SHOPIFY_APP_URL: "https://booknetic.site",
  SCOPES: "read_orders, write_products",
};

describe("readShopifyConfig", () => {
  it("parses a valid environment into normalized config", () => {
    const config = readShopifyConfig(validEnv);
    expect(config).toEqual({
      apiKey: "a77f681a1b6d47085b1a743737f34976",
      apiSecretKey: "shpss_test",
      appUrl: "https://booknetic.site",
      scopes: ["read_orders", "write_products"],
      apiVersion: "2026-07",
    });
  });

  it("rejects a missing API key", () => {
    expect(() => readShopifyConfig({ ...validEnv, SHOPIFY_API_KEY: "" })).toThrow(/Invalid Shopify configuration/);
  });

  it("rejects an app URL carrying a path, query, or credentials", () => {
    expect(() => readShopifyConfig({ ...validEnv, SHOPIFY_APP_URL: "https://booknetic.site/app" })).toThrow();
    expect(() => readShopifyConfig({ ...validEnv, SHOPIFY_APP_URL: "https://user:pass@booknetic.site" })).toThrow();
  });

  it("allows http only for localhost during development", () => {
    expect(() => readShopifyConfig({ ...validEnv, SHOPIFY_APP_URL: "http://localhost:3000" })).not.toThrow();
    expect(() => readShopifyConfig({ ...validEnv, SHOPIFY_APP_URL: "http://example.com" })).toThrow();
  });

  it("rejects an empty scopes string", () => {
    expect(() => readShopifyConfig({ ...validEnv, SCOPES: "   " })).toThrow();
  });
});
