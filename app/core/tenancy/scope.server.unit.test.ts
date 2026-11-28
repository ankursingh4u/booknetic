import { describe, expect, it, vi } from "vitest";
import { assertWorkspaceId, scopeWorkspaceQuery, validateWorkspaceReferences } from "./scope.server";

describe("scopeWorkspaceQuery", () => {
  it("stamps workspaceId onto a create missing one", () => {
    const result = scopeWorkspaceQuery("Site", "create", { data: { name: "Main", timezone: "UTC" } }, "workspace-a");
    expect(result.data).toEqual({ name: "Main", timezone: "UTC", workspaceId: "workspace-a" });
  });

  it("rejects a create whose data already names a different workspace", () => {
    expect(() =>
      scopeWorkspaceQuery("Site", "create", { data: { name: "Main", timezone: "UTC", workspaceId: "workspace-b" } }, "workspace-a"),
    ).toThrow(/ownership/i);
  });

  it("rejects a nested relation write before it reaches Prisma", () => {
    expect(() =>
      scopeWorkspaceQuery("Workspace", "update", { where: { id: "workspace-a" }, data: { offerings: { deleteMany: {} } } }, "workspace-a"),
    ).toThrow(/nested/i);
  });

  it("rejects bootstrapping a new Workspace through the scoped path", () => {
    expect(() => scopeWorkspaceQuery("Workspace", "create", { data: { domain: "x.myshopify.com" } }, "workspace-a")).toThrow(/bootstrap/i);
  });
});

describe("assertWorkspaceId", () => {
  it("rejects empty and whitespace-padded ids", () => {
    expect(() => assertWorkspaceId("")).toThrow();
    expect(() => assertWorkspaceId(" workspace-a ")).toThrow();
  });
});

describe("validateWorkspaceReferences", () => {
  it("allows a reference the lookup confirms belongs to the workspace", async () => {
    const lookup = vi.fn().mockResolvedValue(true);
    await expect(
      validateWorkspaceReferences("Offering", { workspaceId: "workspace-a", siteId: "site-1" }, "workspace-a", lookup),
    ).resolves.toBeUndefined();
    expect(lookup).toHaveBeenCalledWith("Site", { id: "site-1", AND: [{ workspaceId: "workspace-a" }] });
  });

  it("rejects a reference to a row the lookup says belongs to another workspace", async () => {
    const lookup = vi.fn().mockResolvedValue(false);
    await expect(
      validateWorkspaceReferences("Offering", { workspaceId: "workspace-a", siteId: "site-owned-by-b" }, "workspace-a", lookup),
    ).rejects.toThrow(/does not belong/i);
  });

  it("validates a scalar (undeclared-relation) foreign key via the scalarReferences map", async () => {
    const lookup = vi.fn().mockResolvedValue(true);
    await validateWorkspaceReferences("RosterSeat", { workspaceId: "workspace-a", professionalId: "pro-1" }, "workspace-a", lookup);
    expect(lookup).toHaveBeenCalledWith("Professional", { id: "pro-1", AND: [{ workspaceId: "workspace-a" }] });
  });
});
