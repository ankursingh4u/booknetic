import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function createNonce(): { nonce: string; nonceHash: string } {
  const nonce = randomBytes(32).toString("hex");
  return { nonce, nonceHash: createHash("sha256").update(nonce).digest("hex") };
}

export function verifyNonce(nonceHash: string, nonce: string): boolean {
  const expected = Buffer.from(createHash("sha256").update(nonce).digest("hex"));
  const provided = Buffer.from(nonceHash);
  if (expected.length !== provided.length) return false;
  return timingSafeEqual(expected, provided);
}
