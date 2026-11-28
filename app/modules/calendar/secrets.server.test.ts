import { describe, expect, it } from "vitest";
import { createNonce, verifyNonce } from "./secrets.server";

describe("createNonce / verifyNonce", () => {
  it("verifies a nonce against its own hash", () => {
    const { nonce, nonceHash } = createNonce();
    expect(verifyNonce(nonceHash, nonce)).toBe(true);
  });

  it("rejects a wrong nonce", () => {
    const { nonceHash } = createNonce();
    expect(verifyNonce(nonceHash, "wrong-nonce")).toBe(false);
  });

  it("produces a fresh, unique nonce each call", () => {
    const a = createNonce();
    const b = createNonce();
    expect(a.nonce).not.toBe(b.nonce);
  });
});
