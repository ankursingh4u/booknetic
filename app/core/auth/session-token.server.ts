import { createHmac, timingSafeEqual } from "node:crypto";

const shopDomainPattern = /^https:\/\/([a-z0-9][a-z0-9-]*\.myshopify\.com)$/;

interface SessionTokenClaims {
  dest: string;
  aud: string;
  exp: number;
  nbf: number;
}

function verifySignature(header: string, payload: string, signature: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== providedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, providedBuffer);
}

/** Verifies a Shopify App Bridge session token (JWT) directly, without going through the SDK's
 * authenticate.admin — needed for routes reached by a top-level navigation with no `host` param
 * (Google's OAuth consent screen can't render inside the embedded admin iframe due to
 * X-Frame-Options, so /auth/google/start must be a top-level link, and authenticate.admin's
 * host-param validation would otherwise bounce it through an App Bridge redirect). */
export function shopFromSessionToken(token: string, clientId: string, clientSecret: string, now = new Date()): string {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed session token");
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  if (!verifySignature(headerPart, payloadPart, signaturePart, clientSecret)) throw new Error("Invalid session token signature");

  const claims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as SessionTokenClaims;
  if (claims.aud !== clientId) throw new Error("Session token audience mismatch");

  const nowSeconds = now.getTime() / 1000;
  if (typeof claims.exp !== "number" || nowSeconds >= claims.exp) throw new Error("Session token expired");
  if (typeof claims.nbf !== "number" || nowSeconds < claims.nbf) throw new Error("Session token not yet valid");

  const match = shopDomainPattern.exec(claims.dest);
  if (!match) throw new Error("Invalid session token shop domain");
  return match[1]!;
}
