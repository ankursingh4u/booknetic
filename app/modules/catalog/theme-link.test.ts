import { describe, expect, it } from "vitest";
import { themeEditorUrl } from "./theme-link";

describe("themeEditorUrl", () => {
  it("builds a deep link that queues the booking block on the product's page", () => {
    const url = themeEditorUrl("test-1-rrxhfdg3.myshopify.com", "a77f681a1b6d47085b1a743737f3497a", "haircut");
    expect(url).toBe("https://admin.shopify.com/store/test-1-rrxhfdg3/themes/current/editor?previewPath=%2Fproducts%2Fhaircut&addAppBlockId=a77f681a1b6d47085b1a743737f3497a%2Fbooking&target=mainSection");
  });
  it("never includes a template param, which would override previewPath", () => {
    const url = themeEditorUrl("test-1-rrxhfdg3.myshopify.com", "a77f681a1b6d47085b1a743737f3497a", "haircut");
    expect(new URL(url).searchParams.has("template")).toBe(false);
  });
  it("rejects malformed inputs", () => {
    expect(() => themeEditorUrl("not-a-shop", "a77f681a1b6d47085b1a743737f3497a", "handle")).toThrow();
    expect(() => themeEditorUrl("shop.myshopify.com", "not-hex", "handle")).toThrow();
    expect(() => themeEditorUrl("shop.myshopify.com", "a77f681a1b6d47085b1a743737f3497a", "Bad Handle")).toThrow();
  });
});
