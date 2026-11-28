import { describe, expect, it, vi } from "vitest";
import { processDueNotifications } from "./dispatch.server";

function fakeDb(options: {
  tasks: Record<string, unknown>[];
  appointments: Record<string, unknown>[];
  offerings: Record<string, unknown>[];
  templates: Record<string, unknown>[];
}) {
  return {
    dispatchTask: {
      findMany: vi.fn(async () => options.tasks),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const task = options.tasks.find((t) => t.id === where.id)!;
        Object.assign(task, data);
        return task;
      }),
    },
    appointment: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => options.appointments.find((a) => a.id === where.id) ?? null),
    },
    offering: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => options.offerings.find((o) => o.id === where.id) ?? null),
    },
    messageTemplate: {
      findFirst: vi.fn(async ({ where }: { where: { workspaceId: string; type: string; channel: string } }) =>
        options.templates.find((t) => t.workspaceId === where.workspaceId && t.type === where.type && t.channel === where.channel) ?? null),
    },
  };
}

const now = new Date("2027-01-01T00:00:00.000Z");

describe("processDueNotifications", () => {
  it("sends a rendered template and marks the task completed", async () => {
    const db = fakeDb({
      tasks: [{ id: "task-1", appointmentId: "appt-1", kind: "CONFIRMATION", attempts: 0 }],
      appointments: [{ id: "appt-1", workspaceId: "workspace-1", offeringId: "offering-1", customerEmail: "a@example.com", customerName: "Alex", startAt: now }],
      offerings: [{ id: "offering-1", title: "Haircut" }],
      templates: [{ workspaceId: "workspace-1", type: "CONFIRMATION", channel: "email", enabled: true, subject: "Confirmed: {{offeringTitle}}", body: "Hi {{customerName}}" }],
    });
    const send = vi.fn(async () => {});

    const summary = await processDueNotifications(db as never, now, send);

    expect(send).toHaveBeenCalledWith("a@example.com", "Confirmed: Haircut", "Hi Alex");
    expect(summary).toEqual({ sent: 1, failed: 0, skipped: 0 });
    expect(db.dispatchTask.update).toHaveBeenCalledWith({ where: { id: "task-1" }, data: { completedAt: now } });
  });

  it("skips and marks completed when the template is disabled", async () => {
    const db = fakeDb({
      tasks: [{ id: "task-1", appointmentId: "appt-1", kind: "REMINDER", attempts: 0 }],
      appointments: [{ id: "appt-1", workspaceId: "workspace-1", offeringId: "offering-1", customerEmail: "a@example.com", customerName: "Alex", startAt: now }],
      offerings: [{ id: "offering-1", title: "Haircut" }],
      templates: [{ workspaceId: "workspace-1", type: "REMINDER", channel: "email", enabled: false, subject: "x", body: "y" }],
    });
    const send = vi.fn(async () => {});

    const summary = await processDueNotifications(db as never, now, send);

    expect(send).not.toHaveBeenCalled();
    expect(summary).toEqual({ sent: 0, failed: 0, skipped: 1 });
  });

  it("records a failure without marking completed, so it retries next pass", async () => {
    const db = fakeDb({
      tasks: [{ id: "task-1", appointmentId: "appt-1", kind: "CONFIRMATION", attempts: 1 }],
      appointments: [{ id: "appt-1", workspaceId: "workspace-1", offeringId: "offering-1", customerEmail: "a@example.com", customerName: "Alex", startAt: now }],
      offerings: [{ id: "offering-1", title: "Haircut" }],
      templates: [{ workspaceId: "workspace-1", type: "CONFIRMATION", channel: "email", enabled: true, subject: "s", body: "b" }],
    });
    const send = vi.fn(async () => { throw new Error("delivery failed"); });

    const summary = await processDueNotifications(db as never, now, send);

    expect(summary).toEqual({ sent: 0, failed: 1, skipped: 0 });
    expect(db.dispatchTask.update).toHaveBeenCalledWith({ where: { id: "task-1" }, data: { attempts: 2, lastError: "delivery failed" } });
  });
});
