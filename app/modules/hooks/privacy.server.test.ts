import { describe, expect, it, vi } from "vitest";
import { processCustomersDataRequest, processCustomersRedact, processShopRedact } from "./privacy.server";

function fakeDb(appointments: Record<string, unknown>[]) {
  return {
    appointment: {
      findMany: vi.fn(async ({ where }: { where: { workspaceId: string } }) =>
        appointments.filter((a) => a.workspaceId === where.workspaceId)),
      updateMany: vi.fn(async ({ where, data }: { where: { workspaceId: string; id: { in: string[] } }; data: Record<string, unknown> }) => {
        let count = 0;
        for (const a of appointments) {
          if (a.workspaceId === where.workspaceId && where.id.in.includes(a.id as string)) {
            Object.assign(a, data);
            count++;
          }
        }
        return { count };
      }),
    },
    workspace: {
      delete: vi.fn(async () => ({})),
    },
  };
}

describe("processCustomersDataRequest", () => {
  it("looks up matching appointments by customer email without throwing", async () => {
    const appointments = [{ id: "a1", workspaceId: "workspace-1", customerEmail: "alex@example.com", customerId: null }];
    const db = fakeDb(appointments);
    await expect(processCustomersDataRequest(db as never, "workspace-1", { customer: { email: "alex@example.com" } })).resolves.toBeUndefined();
    expect(db.appointment.findMany).toHaveBeenCalled();
  });

  it("is a no-op when the payload has no customer identifiers", async () => {
    const db = fakeDb([]);
    await expect(processCustomersDataRequest(db as never, "workspace-1", {})).resolves.toBeUndefined();
    expect(db.appointment.findMany).not.toHaveBeenCalled();
  });
});

describe("processCustomersRedact", () => {
  it("anonymizes PII on matching appointments but leaves the row (and revenue history) intact", async () => {
    const appointments = [{ id: "a1", workspaceId: "workspace-1", customerEmail: "alex@example.com", customerId: null, customerName: "Alex", priceCents: 1000 }];
    const db = fakeDb(appointments);

    await processCustomersRedact(db as never, "workspace-1", { customer: { email: "alex@example.com" } });

    expect(appointments[0]!.customerEmail).toBe("");
    expect(appointments[0]!.customerName).toBeNull();
    expect(appointments[0]!.priceCents).toBe(1000);
  });

  it("does not touch appointments for a different customer", async () => {
    const appointments = [{ id: "a1", workspaceId: "workspace-1", customerEmail: "other@example.com", customerId: null, customerName: "Other" }];
    const db = fakeDb(appointments);

    await processCustomersRedact(db as never, "workspace-1", { customer: { email: "alex@example.com" } });

    expect(appointments[0]!.customerEmail).toBe("other@example.com");
  });

  it("matches by customer id as well as email", async () => {
    const appointments = [{ id: "a1", workspaceId: "workspace-1", customerEmail: "alex@example.com", customerId: "42", customerName: "Alex" }];
    const db = fakeDb(appointments);

    await processCustomersRedact(db as never, "workspace-1", { customer: { id: 42 } });

    expect(appointments[0]!.customerEmail).toBe("");
  });
});

describe("processShopRedact", () => {
  it("deletes the workspace, cascading to all of its data", async () => {
    const db = fakeDb([]);
    await processShopRedact(db as never, "workspace-1");
    expect(db.workspace.delete).toHaveBeenCalledWith({ where: { id: "workspace-1" } });
  });
});
