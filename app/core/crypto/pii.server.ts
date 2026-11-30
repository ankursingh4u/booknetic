import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

function keyFromEnv(): Buffer {
  const raw = process.env.PII_ENCRYPTION_KEY;
  if (!raw) throw new Error("PII_ENCRYPTION_KEY is not set — required to read or write customer PII");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("PII_ENCRYPTION_KEY must decode to exactly 32 bytes (base64-encoded AES-256 key)");
  return key;
}

/** AES-256-GCM, random IV per call. Encrypting the same plaintext twice yields different
 * ciphertext — this is encryption at rest for customer PII, not a searchable/deterministic index.
 * Empty strings pass through unencrypted: an already-redacted field has nothing left to protect. */
export function encryptPII(plaintext: string): string {
  if (plaintext === "") return "";
  const key = keyFromEnv();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return ["v1", iv.toString("base64"), authTag.toString("base64"), ciphertext.toString("base64")].join(":");
}

export function decryptPII(stored: string): string {
  if (stored === "") return "";
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Unrecognized PII ciphertext format");
  const ivB64 = parts[1]!;
  const authTagB64 = parts[2]!;
  const ciphertextB64 = parts[3]!;
  const key = keyFromEnv();
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(authTagB64, "base64"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertextB64, "base64")), decipher.final()]);
  return plaintext.toString("utf8");
}
