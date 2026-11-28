import { describe, expect, it, vi } from "vitest";
import { DEFAULT_TEMPLATES, ensureDefaultMessageTemplates } from "./templates.server";

function fakeDb() {
  const rows: Record<string, unknown>[] = [];
  return {
    rows,
    messageTemplate: {
      count: vi.fn(async () => rows.length),
      createMany: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => { rows.push(...data); }),
    },
  };
}

describe("ensureDefaultMessageTemplates", () => {
  it("seeds one default template per type/channel for a brand-new workspace", async () => {
    const db = fakeDb();
    await ensureDefaultMessageTemplates(db as never, "workspace-1");
    expect(db.rows).toHaveLength(DEFAULT_TEMPLATES.length);
    expect(db.rows.every((row) => row.workspaceId === "workspace-1")).toBe(true);
  });

  it("does nothing if templates already exist", async () => {
    const db = fakeDb();
    db.rows.push({ type: "CONFIRMATION" });
    await ensureDefaultMessageTemplates(db as never, "workspace-1");
    expect(db.rows).toHaveLength(1);
  });
});
