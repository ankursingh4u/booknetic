import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { shopFromSessionToken } from "./session-token.server";

const CLIENT_ID = "a77f681a1b6d47085b1a743737f34976";
const CLIENT_SECRET = "test-secret";

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function makeToken(claims: Record<string, unknown>, secret = CLIENT_SECRET): string {
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify(claims));
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

function baseClaims(now: number) {
  return {
    iss: "https://test-shop.myshopify.com/admin",
    dest: "https://test-shop.myshopify.com",
    aud: CLIENT_ID,
    sub: "1",
    exp: now / 1000 + 60,
    nbf: now / 1000 - 60,
    iat: now / 1000 - 60,
    jti: "abc",
    sid: "def",
  };
}

describe("shopFromSessionToken", () => {
  it("returns the shop domain for a validly signed, current token", () => {
    const now = Date.parse("2027-01-01T00:00:00.000Z");
    const token = makeToken(baseClaims(now));
    expect(shopFromSessionToken(token, CLIENT_ID, CLIENT_SECRET, new Date(now))).toBe("test-shop.myshopify.com");
  });

  it("rejects a token signed with the wrong secret", () => {
    const now = Date.parse("2027-01-01T00:00:00.000Z");
    const token = makeToken(baseClaims(now), "wrong-secret");
    expect(() => shopFromSessionToken(token, CLIENT_ID, CLIENT_SECRET, new Date(now))).toThrow();
  });

  it("rejects a token for the wrong audience (client id)", () => {
    const now = Date.parse("2027-01-01T00:00:00.000Z");
    const token = makeToken({ ...baseClaims(now), aud: "someone-else" });
    expect(() => shopFromSessionToken(token, CLIENT_ID, CLIENT_SECRET, new Date(now))).toThrow();
  });

  it("rejects an expired token", () => {
    const now = Date.parse("2027-01-01T00:00:00.000Z");
    const token = makeToken({ ...baseClaims(now), exp: now / 1000 - 120 });
    expect(() => shopFromSessionToken(token, CLIENT_ID, CLIENT_SECRET, new Date(now))).toThrow();
  });

  it("rejects a not-yet-valid token", () => {
    const now = Date.parse("2027-01-01T00:00:00.000Z");
    const token = makeToken({ ...baseClaims(now), nbf: now / 1000 + 120 });
    expect(() => shopFromSessionToken(token, CLIENT_ID, CLIENT_SECRET, new Date(now))).toThrow();
  });

  it("rejects a dest that isn't a myshopify.com domain", () => {
    const now = Date.parse("2027-01-01T00:00:00.000Z");
    const token = makeToken({ ...baseClaims(now), dest: "https://evil.example.com" });
    expect(() => shopFromSessionToken(token, CLIENT_ID, CLIENT_SECRET, new Date(now))).toThrow();
  });

  it("rejects a malformed token", () => {
    expect(() => shopFromSessionToken("not-a-jwt", CLIENT_ID, CLIENT_SECRET, new Date())).toThrow();
  });
});
