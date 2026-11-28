import { describe, expect, it } from "vitest";
import { getWorkspaceDatabase } from "../db/client.server";

// A terminal query extension returns the intercepted args, so these tests exercise
// the real Prisma extension dispatch without contacting PostgreSQL.
function capturedDatabase(workspaceId: string) {
  return getWorkspaceDatabase(workspaceId).$extends({
    query: {
      async $allOperations({ args }) {
        return args as never;
      },
    },
  });
}

describe("workspace-scoped Prisma dispatch", () => {
  it("intersects a direct-model read with the workspace filter", async () => {
    const result = await capturedDatabase("workspace-a").offering.findMany({ where: { active: true } });
    expect(result).toEqual({ where: { active: true, AND: [{ workspaceId: "workspace-a" }] } });
  });

  it("preserves a unique key while still restricting ownership", async () => {
    const result = await capturedDatabase("workspace-a").appointment.findUnique({ where: { id: "appointment-b" } });
    expect(result).toEqual({ where: { id: "appointment-b", AND: [{ workspaceId: "workspace-a" }] } });
  });

  it("scopes a join model through its parents instead of a direct workspaceId column", async () => {
    const result = await capturedDatabase("workspace-a").offeringProfessional.findMany({ where: { offeringId: "o1" } });
    expect(result).toEqual({
      where: { offeringId: "o1", AND: [{ offering: { workspaceId: "workspace-a" }, professional: { workspaceId: "workspace-a" } }] },
    });
  });

  it("blocks raw queries — they bypass model-level scoping entirely", async () => {
    await expect(capturedDatabase("workspace-a").$queryRawUnsafe("SELECT 1")).rejects.toThrow(/raw quer/i);
  });

  it("blocks a nested relation write that could reach another workspace's rows", async () => {
    await expect(
      capturedDatabase("workspace-a").workspace.update({
        where: { id: "workspace-a" },
        data: { offerings: { deleteMany: {} } },
      }),
    ).rejects.toThrow(/nested/i);
  });

  it("rejects an empty or whitespace workspaceId outright", () => {
    expect(() => getWorkspaceDatabase("")).toThrow(/workspaceId/i);
    expect(() => getWorkspaceDatabase("  ")).toThrow(/workspaceId/i);
  });
});
