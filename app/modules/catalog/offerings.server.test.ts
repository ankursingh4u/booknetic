import { describe, expect, it, vi } from "vitest";
import { CatalogError, createOffering, listOfferings, setOfferingActive, updateOffering } from "./offerings.server";

function fakeDb() {
  const offerings = new Map<string, Record<string, unknown>>();
  const links = new Map<string, Set<string>>(); // offeringId -> professionalIds
  let nextId = 1;
  return {
    offerings, links,
    offering: {
      findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        for (const row of offerings.values()) {
          if (where.slug !== undefined && row.slug !== where.slug) continue;
          if (where.id && typeof where.id === "object" && "not" in (where.id as object)) {
            if (row.id === (where.id as { not: string }).not) continue;
          }
          return row;
        }
        return null;
      }),
      findMany: vi.fn(async () => [...offerings.values()]),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = "offering-" + nextId++;
        const row = { ...data, id, active: true };
        offerings.set(id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = { ...offerings.get(where.id), ...data };
        offerings.set(where.id, row);
        return row;
      }),
    },
    offeringProfessional: {
      deleteMany: vi.fn(async ({ where }: { where: { offeringId: string } }) => { links.delete(where.offeringId); }),
      createMany: vi.fn(async ({ data }: { data: { offeringId: string; professionalId: string }[] }) => {
        for (const row of data) {
          const set = links.get(row.offeringId) ?? new Set<string>();
          set.add(row.professionalId);
          links.set(row.offeringId, set);
        }
      }),
    },
  };
}

const validInput = {
  siteId: "site-1", title: "Haircut", slug: "haircut", durationMin: 30,
  bufferBefore: 0, bufferAfter: 0, capacity: 1, priceCents: 0,
  minNoticeHours: 1, maxAdvanceDays: 60, professionalIds: ["pro-1"],
};

describe("createOffering", () => {
  it("creates an offering and links its professionals", async () => {
    const db = fakeDb();
    const offering = await createOffering(db as never, "workspace-1", validInput);

    expect(offering.title).toBe("Haircut");
    expect(db.links.get(offering.id as string)).toEqual(new Set(["pro-1"]));
  });

  it("rejects a slug that collides with an existing offering", async () => {
    const db = fakeDb();
    await createOffering(db as never, "workspace-1", validInput);

    await expect(createOffering(db as never, "workspace-1", validInput)).rejects.toThrow(CatalogError);
  });
});

describe("updateOffering", () => {
  it("replaces the professional links on update", async () => {
    const db = fakeDb();
    const offering = await createOffering(db as never, "workspace-1", validInput);

    await updateOffering(db as never, offering.id as string, { ...validInput, professionalIds: ["pro-2", "pro-3"] });

    expect(db.links.get(offering.id as string)).toEqual(new Set(["pro-2", "pro-3"]));
  });

  it("allows keeping the same slug on the same offering", async () => {
    const db = fakeDb();
    const offering = await createOffering(db as never, "workspace-1", validInput);

    await expect(updateOffering(db as never, offering.id as string, validInput)).resolves.toBeTruthy();
  });

  it("rejects a slug collision against a different offering", async () => {
    const db = fakeDb();
    const first = await createOffering(db as never, "workspace-1", validInput);
    await createOffering(db as never, "workspace-1", { ...validInput, slug: "manicure" });

    await expect(updateOffering(db as never, first.id as string, { ...validInput, slug: "manicure" })).rejects.toThrow(CatalogError);
  });
});

describe("setOfferingActive / listOfferings", () => {
  it("archives and restores, and listOfferings reflects current state", async () => {
    const db = fakeDb();
    const offering = await createOffering(db as never, "workspace-1", validInput);

    await setOfferingActive(db as never, offering.id as string, false);
    expect((await listOfferings(db as never))[0]!.active).toBe(false);

    await setOfferingActive(db as never, offering.id as string, true);
    expect((await listOfferings(db as never))[0]!.active).toBe(true);
  });
});
