import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { piiEncryptionExtensionArgs } from "./pii-extension.server";

describe("piiEncryptionExtensionArgs", () => {
  beforeEach(() => { process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64"); });
  afterEach(() => { delete process.env.PII_ENCRYPTION_KEY; });

  const run = piiEncryptionExtensionArgs.query.$allOperations;

  it("encrypts PII fields in create args before they reach the query, and decrypts the result", async () => {
    const query = vi.fn(async (args: { data: { customerEmail: string; customerName: string } }) => ({
      id: "a1", customerEmail: args.data.customerEmail, customerName: args.data.customerName,
    }));

    const result = await run({
      model: "Appointment", operation: "create",
      args: { data: { customerEmail: "alex@example.com", customerName: "Alex" } },
      query,
    } as never);

    const passedArgs = query.mock.calls[0]![0] as { data: { customerEmail: string; customerName: string } };
    expect(passedArgs.data.customerEmail).not.toBe("alex@example.com");
    expect(passedArgs.data.customerName).not.toBe("Alex");
    expect(result).toEqual({ id: "a1", customerEmail: "alex@example.com", customerName: "Alex" });
  });

  it("decrypts an array result (findMany)", async () => {
    const query = vi.fn(async (args: { data: { customerEmail: string } }) => [
      { id: "a1", customerEmail: args.data.customerEmail },
    ]);
    const result = await run({
      model: "Appointment", operation: "create",
      args: { data: { customerEmail: "sam@example.com" } },
      query,
    } as never);
    expect(result).toEqual([{ id: "a1", customerEmail: "sam@example.com" }]);
  });

  it("leaves other models untouched", async () => {
    const query = vi.fn(async (args: unknown) => args);
    const args = { data: { domain: "store.myshopify.com" } };
    const result = await run({ model: "Workspace", operation: "create", args, query } as never);
    expect(query).toHaveBeenCalledWith(args);
    expect(result).toEqual(args);
  });

  it("passes through a null result (e.g. findUnique miss)", async () => {
    const query = vi.fn(async () => null);
    const result = await run({ model: "Appointment", operation: "findUnique", args: { where: { id: "x" } }, query } as never);
    expect(result).toBeNull();
  });
});
