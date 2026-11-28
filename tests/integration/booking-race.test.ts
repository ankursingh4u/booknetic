import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAppointmentDirect, ReservationError } from "../../app/modules/reservations/service.server";

const TEST_DATABASE_URL = process.env.BOOKNETIC_TEST_DATABASE_URL;

describe.skipIf(!TEST_DATABASE_URL)("booking race safety (real Postgres, advisory lock)", () => {
  let client: PrismaClient;
  let workspaceId: string;
  let siteId: string;
  let professionalId: string;

  beforeAll(async () => {
    client = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });
    const domain = `race-test-${Date.now()}.myshopify.com`;
    const workspace = await client.workspace.create({ data: { domain, accessToken: "test", scope: "" } });
    workspaceId = workspace.id;
    const site = await client.site.create({ data: { workspaceId, name: "Main", timezone: "UTC" } });
    siteId = site.id;
    const professional = await client.professional.create({
      data: { workspaceId, firstName: "A", lastName: "B", email: "a@example.com", timezone: "UTC", siteIds: [siteId] },
    });
    professionalId = professional.id;
  });

  afterAll(async () => {
    await client.workspace.delete({ where: { id: workspaceId } });
    await client.$disconnect();
  });

  async function makeOffering(capacity: number) {
    return client.offering.create({
      data: {
        workspaceId, siteId, title: "Race offering " + capacity, slug: "race-" + capacity + "-" + Date.now(),
        durationMin: 30, capacity,
      },
    });
  }

  function attemptSlot(offeringId: string, startAt: Date, endAt: Date, email: string) {
    return createAppointmentDirect(client, workspaceId, {
      offeringId, professionalId, siteId, startAt, endAt, quantity: 1, customerEmail: email,
    }).then(() => "ok" as const).catch((error) => {
      if (error instanceof ReservationError) return "full" as const;
      throw error;
    });
  }

  it("lets exactly one concurrent request win when capacity is 1", async () => {
    const offering = await makeOffering(1);
    const startAt = new Date("2027-06-01T09:00:00.000Z");
    const endAt = new Date("2027-06-01T09:30:00.000Z");

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => attemptSlot(offering.id, startAt, endAt, `customer${i}@example.com`)),
    );

    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.filter((r) => r === "full")).toHaveLength(4);

    const stored = await client.appointment.findMany({ where: { offeringId: offering.id } });
    expect(stored).toHaveLength(1);
  });

  it("lets exactly `capacity` concurrent requests win for a partial-fill offering", async () => {
    const offering = await makeOffering(3);
    const startAt = new Date("2027-06-02T09:00:00.000Z");
    const endAt = new Date("2027-06-02T09:30:00.000Z");

    const results = await Promise.all(
      Array.from({ length: 7 }, (_, i) => attemptSlot(offering.id, startAt, endAt, `customer${i}@example.com`)),
    );

    expect(results.filter((r) => r === "ok")).toHaveLength(3);
    expect(results.filter((r) => r === "full")).toHaveLength(4);

    const stored = await client.appointment.findMany({ where: { offeringId: offering.id } });
    expect(stored).toHaveLength(3);
  });

  it("rejects a different offering's overlapping request even with spare capacity elsewhere", async () => {
    const offeringA = await makeOffering(5);
    const offeringB = await makeOffering(5);
    const startAt = new Date("2027-06-03T09:00:00.000Z");
    const endAt = new Date("2027-06-03T09:30:00.000Z");

    const first = await attemptSlot(offeringA.id, startAt, endAt, "first@example.com");
    const second = await attemptSlot(offeringB.id, startAt, endAt, "second@example.com");

    expect(first).toBe("ok");
    expect(second).toBe("full");
  });
});
