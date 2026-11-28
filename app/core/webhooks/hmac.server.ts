import { createHmac, timingSafeEqual } from "node:crypto";

/** Shopify signs the raw, unparsed request body — verify before anything touches the payload. */
export function verifyShopifyHmac(rawBody: string, hmacHeader: string | null, secret: string): boolean {
  if (!hmacHeader) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(hmacHeader);
  if (expectedBuffer.length !== providedBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, providedBuffer);
}
