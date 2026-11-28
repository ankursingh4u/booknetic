import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyShopifyHmac } from "./hmac.server";

const secret = "test-secret";

function sign(body: string, withSecret = secret) {
  return createHmac("sha256", withSecret).update(body, "utf8").digest("base64");
}

describe("verifyShopifyHmac", () => {
  it("accepts a correctly signed body", () => {
    const body = JSON.stringify({ id: 123 });
    expect(verifyShopifyHmac(body, sign(body), secret)).toBe(true);
  });

  it("rejects a tampered body", () => {
    const body = JSON.stringify({ id: 123 });
    const tampered = JSON.stringify({ id: 456 });
    expect(verifyShopifyHmac(tampered, sign(body), secret)).toBe(false);
  });

  it("rejects a signature made with the wrong secret", () => {
    const body = JSON.stringify({ id: 123 });
    expect(verifyShopifyHmac(body, sign(body, "wrong-secret"), secret)).toBe(false);
  });

  it("rejects a missing header", () => {
    expect(verifyShopifyHmac("{}", null, secret)).toBe(false);
  });

  it("rejects a header of a different length without throwing", () => {
    expect(verifyShopifyHmac("{}", "short", secret)).toBe(false);
  });
});
