import { decryptPII, encryptPII } from "./pii.server";

/** Fields that hold customer PII and must never be persisted as plaintext. Keyed by Prisma model
 * name exactly as it appears in query args (`model` from the extension's $allOperations hook). */
const PII_FIELDS: Record<string, readonly string[]> = {
  Appointment: ["customerEmail", "customerName", "customerPhone"],
};

function transformRecord(record: Record<string, unknown>, fields: readonly string[], transform: (value: string) => string) {
  for (const field of fields) {
    const value = record[field];
    if (typeof value === "string") record[field] = transform(value);
  }
}

function encryptArgs(args: unknown, fields: readonly string[]) {
  if (!args || typeof args !== "object") return args;
  const next = { ...(args as Record<string, unknown>) };
  for (const key of ["data"]) {
    const value = next[key];
    if (Array.isArray(value)) {
      next[key] = value.map((item) => {
        const copy = { ...item };
        transformRecord(copy, fields, encryptPII);
        return copy;
      });
    } else if (value && typeof value === "object") {
      const copy = { ...(value as Record<string, unknown>) };
      transformRecord(copy, fields, encryptPII);
      next[key] = copy;
    }
  }
  return next;
}

function decryptResult(result: unknown, fields: readonly string[]): unknown {
  if (Array.isArray(result)) return result.map((item) => decryptResult(item, fields));
  if (result && typeof result === "object") {
    const copy = { ...(result as Record<string, unknown>) };
    transformRecord(copy, fields, decryptPII);
    return copy;
  }
  return result;
}

/** Transparent encrypt-at-rest for customer PII columns. Applied once, on the base Prisma
 * singleton, so every consumer inherits it: the raw client, the workspace-scoped client built on
 * top of it (getWorkspaceDatabase), and the hand-rolled transaction Proxy (scopeTransactionClient)
 * — which forwards to the already-extended `tx` it was built from, so it never has to know this
 * exists. Writes are encrypted before they reach Postgres; reads are decrypted after they leave
 * it. GDPR lookups by customer email/id (app/modules/hooks/privacy.server.ts) can't filter on the
 * encrypted column in a WHERE clause, so they fetch and decrypt in application code instead. */
export const piiEncryptionExtensionArgs = {
  name: "booknetic-pii-encryption",
  query: {
    async $allOperations({ model, args, query }: { model?: string; operation: string; args: unknown; query: (args: unknown) => unknown }) {
      const fields = model ? PII_FIELDS[model] : undefined;
      if (!fields) return query(args);
      const result = await query(encryptArgs(args, fields));
      return decryptResult(result, fields);
    },
  },
};
