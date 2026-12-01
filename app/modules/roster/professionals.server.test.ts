import { describe, expect, it, vi } from "vitest";
import { createProfessional } from "./professionals.server";

function fakeDb() {
  let nextId = 1;
  return {
    professional: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...data, id: "professional-" + nextId++, active: true })),
    },
  };
}

const validInput = {
  firstName: "Jordan", lastName: "Lee", email: "jordan@example.com",
  timezone: "America/New_York", siteIds: ["site-1"],
};

describe("createProfessional", () => {
  it("creates a professional scoped to the workspace", async () => {
    const db = fakeDb();
    const professional = await createProfessional(db as never, "workspace-1", validInput);

    expect(professional).toMatchObject({ firstName: "Jordan", lastName: "Lee", email: "jordan@example.com", workspaceId: "workspace-1" });
  });

  it("defaults an omitted last name to an empty string", async () => {
    const db = fakeDb();
    const professional = await createProfessional(db as never, "workspace-1", { ...validInput, lastName: undefined as never });
    expect(professional.lastName).toBe("");
  });

  it("rejects an invalid email", async () => {
    const db = fakeDb();
    await expect(createProfessional(db as never, "workspace-1", { ...validInput, email: "not-an-email" })).rejects.toThrow();
  });

  it("rejects an empty site list", async () => {
    const db = fakeDb();
    await expect(createProfessional(db as never, "workspace-1", { ...validInput, siteIds: [] })).rejects.toThrow();
  });
});
