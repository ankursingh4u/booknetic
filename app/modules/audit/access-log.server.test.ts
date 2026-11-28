import { describe, expect, it, vi } from "vitest";
import { logAccess } from "./access-log.server";

describe("logAccess", () => {
  it("records the actor, action, and record count", async () => {
    const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "entry-1", ...data }));
    const db = { auditEntry: { create } };

    await logAccess(db as never, "workspace-1", "merchant-1", "view_bookings", 12);

    expect(create).toHaveBeenCalledWith({ data: { workspaceId: "workspace-1", actor: "merchant-1", action: "view_bookings", recordCount: 12 } });
  });

  it("never throws even if the write fails — auditing must not break the page it's logging", async () => {
    const create = vi.fn(async () => { throw new Error("db down"); });
    const db = { auditEntry: { create } };

    await expect(logAccess(db as never, "workspace-1", "merchant-1", "view_bookings", 1)).resolves.toBeUndefined();
  });
});
