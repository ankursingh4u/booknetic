import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHold } from "../../app/modules/reservations/holds.server";
import { promoteHoldToAppointment } from "../../app/modules/reservations/holds.server";
import { createAppointmentDirect, ReservationError } from "../../app/modules/reservations/service.server";

const TEST_DATABASE_URL = process.env.BOOKNETIC_TEST_DATABASE_URL;

describe.skipIf(!TEST_DATABASE_URL)("holds -> appointment promotion (real Postgres)", () => {
  let client: PrismaClient;
  let workspaceId: string;
  let siteId: string;
  let professionalId: string;

  beforeAll(async () => {
    client = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });
    const workspace = await client.workspace.create({ data: { domain: `holds-test-${Date.now()}.myshopify.com`, accessToken: "test", scope: "" } });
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
      data: { workspaceId, siteId, title: "Holds offering " + capacity, slug: "holds-" + capacity + "-" + Date.now(), durationMin: 30, capacity },
    });
  }

  it("a hold occupies capacity, blocking a direct-booking attempt at the same slot", async () => {
    const offering = await makeOffering(1);
    const startAt = new Date("2027-07-01T09:00:00.000Z");
    const endAt = new Date("2027-07-01T09:30:00.000Z");

    await createHold(client, workspaceId, {
      offeringId: offering.id, professionalId, siteId, startAt, endAt, priceCents: 1000, idempotencyKey: "cart-1",
    });

    await expect(createAppointmentDirect(client, workspaceId, {
      offeringId: offering.id, professionalId, siteId, startAt, endAt, customerEmail: "late@example.com",
    })).rejects.toThrow(ReservationError);
  });

  it("promotes a hold to a confirmed appointment on paid-order webhook, idempotently", async () => {
    const offering = await makeOffering(1);
    const startAt = new Date("2027-07-02T09:00:00.000Z");
    const endAt = new Date("2027-07-02T09:30:00.000Z");

    const hold = await createHold(client, workspaceId, {
      offeringId: offering.id, professionalId, siteId, startAt, endAt, priceCents: 1000, idempotencyKey: "cart-2",
    });

    const order = { orderId: "order-1", orderLineId: "line-1", customerEmail: "buyer@example.com", paidCents: 1000 };
    const first = await promoteHoldToAppointment(client, workspaceId, hold.id, order);
    const second = await promoteHoldToAppointment(client, workspaceId, hold.id, order);

    expect(first.id).toBe(second.id);
    expect(first.status).toBe("CONFIRMED");

    const stored = await client.appointment.findMany({ where: { holdId: hold.id } });
    expect(stored).toHaveLength(1);

    const tasks = await client.dispatchTask.findMany({ where: { appointmentId: first.id } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.kind).toBe("CONFIRMATION");
  });

  it("returns the same hold for a repeated idempotency key instead of double-booking", async () => {
    const offering = await makeOffering(1);
    const startAt = new Date("2027-07-03T09:00:00.000Z");
    const endAt = new Date("2027-07-03T09:30:00.000Z");

    const first = await createHold(client, workspaceId, {
      offeringId: offering.id, professionalId, siteId, startAt, endAt, priceCents: 1000, idempotencyKey: "cart-3",
    });
    const second = await createHold(client, workspaceId, {
      offeringId: offering.id, professionalId, siteId, startAt, endAt, priceCents: 1000, idempotencyKey: "cart-3",
    });

    expect(first.id).toBe(second.id);
  });
});
