import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decryptPII, encryptPII } from "./pii.server";

describe("encryptPII / decryptPII", () => {
  const originalKey = process.env.PII_ENCRYPTION_KEY;
  beforeEach(() => { process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64"); });
  afterEach(() => { process.env.PII_ENCRYPTION_KEY = originalKey; });

  it("round-trips a plaintext value", () => {
    const ciphertext = encryptPII("alex@example.com");
    expect(ciphertext).not.toBe("alex@example.com");
    expect(decryptPII(ciphertext)).toBe("alex@example.com");
  });

  it("produces different ciphertext for the same plaintext on each call", () => {
    const a = encryptPII("alex@example.com");
    const b = encryptPII("alex@example.com");
    expect(a).not.toBe(b);
    expect(decryptPII(a)).toBe("alex@example.com");
    expect(decryptPII(b)).toBe("alex@example.com");
  });

  it("passes empty strings through unencrypted", () => {
    expect(encryptPII("")).toBe("");
    expect(decryptPII("")).toBe("");
  });

  it("rejects tampered ciphertext instead of returning corrupted plaintext", () => {
    const ciphertext = encryptPII("alex@example.com");
    const tampered = ciphertext.slice(0, -4) + "AAAA";
    expect(() => decryptPII(tampered)).toThrow();
  });

  it("throws clearly when PII_ENCRYPTION_KEY is missing", () => {
    delete process.env.PII_ENCRYPTION_KEY;
    expect(() => encryptPII("alex@example.com")).toThrow(/PII_ENCRYPTION_KEY/);
  });

  it("throws clearly when PII_ENCRYPTION_KEY is the wrong length", () => {
    process.env.PII_ENCRYPTION_KEY = Buffer.alloc(16, 1).toString("base64");
    expect(() => encryptPII("alex@example.com")).toThrow(/32 bytes/);
  });
});
