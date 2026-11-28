import { Prisma } from "@prisma/client";

type Args = Record<string, unknown>;

// Models carrying a direct workspaceId column.
const directModels = new Set([
  "AuditEntry", "Subscription", "RosterSeat", "Site", "Professional", "LeaveRequest",
  "Offering", "ScheduleRule", "ExtraHours", "Closure", "Appointment", "IntakeField",
  "MessageTemplate", "AnalyticsSnapshot", "StandbyRequest", "Hold", "InboundEvent",
  "DispatchTask", "CalendarOAuthState", "SeatMeterEntry",
]);
// Join/child models scoped only through a parent relation.
const relationModels = new Set(["OfferingProfessional", "IntakeResponse", "DispatchLog"]);

const readOperations = new Set([
  "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany",
  "count", "aggregate", "groupBy", "delete", "deleteMany",
]);
const createOperations = new Set(["create", "createMany", "createManyAndReturn"]);
const updateOperations = new Set(["update", "updateMany", "updateManyAndReturn"]);

// Foreign keys stored as plain scalars (no declared Prisma relation) that still need an
// ownership check before a write can attach a row to them.
const scalarReferences: Record<string, { type: string; relationFromFields: string[]; relationToFields: string[] }[]> = {
  RosterSeat: [{ type: "Professional", relationFromFields: ["professionalId"], relationToFields: ["id"] }],
  StandbyRequest: [
    { type: "Offering", relationFromFields: ["offeringId"], relationToFields: ["id"] },
    { type: "Professional", relationFromFields: ["professionalId"], relationToFields: ["id"] },
  ],
  IntakeResponse: [{ type: "IntakeField", relationFromFields: ["fieldId"], relationToFields: ["id"] }],
};

function asObject(value: unknown): Args {
  if (value === undefined) return {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Expected Prisma arguments to be an object");
  }
  return value as Args;
}

export function assertWorkspaceId(workspaceId: string): void {
  if (typeof workspaceId !== "string" || workspaceId.trim() !== workspaceId || !workspaceId) {
    throw new Error("A non-empty authenticated workspaceId is required");
  }
}

function ownershipFilter(model: string, workspaceId: string): Args {
  if (model === "Workspace") return { id: workspaceId };
  if (directModels.has(model)) return { workspaceId };
  if (model === "OfferingProfessional") return { offering: { workspaceId }, professional: { workspaceId } };
  if (model === "IntakeResponse") return { appointment: { workspaceId } };
  if (model === "DispatchLog") return { appointment: { is: { workspaceId } } };
  throw new Error("Unsupported tenant model: " + model);
}

function scopeData(model: string, value: unknown, workspaceId: string): Args {
  const data = asObject(value);
  const ownerKey = model === "Workspace" ? "id" : "workspaceId";
  if (ownerKey in data && data[ownerKey] !== workspaceId) {
    throw new Error("Workspace ownership cannot be changed");
  }
  const definition = Prisma.dmmf.datamodel.models.find((entry) => entry.name === model);
  for (const field of definition?.fields ?? []) {
    if (field.kind === "object" && field.name in data) {
      throw new Error("Nested relation writes require a workspace-scoped repository");
    }
  }
  if (relationModels.has(model) || model === "Workspace") return { ...data };
  return { ...data, workspaceId };
}

/** Preserve caller filters, including unique keys, and intersect them with ownership. */
export function scopeWorkspaceQuery(model: string, operation: string, args: Args, workspaceId: string): Args {
  assertWorkspaceId(workspaceId);
  const filter = ownershipFilter(model, workspaceId);
  if (!readOperations.has(operation) && !createOperations.has(operation)
    && !updateOperations.has(operation) && operation !== "upsert") {
    throw new Error("Unsupported tenant operation: " + operation);
  }
  if ((createOperations.has(operation) || operation === "upsert") && model === "Workspace") {
    throw new Error("Workspace bootstrap requires the authenticated identity repository");
  }
  const result = { ...args };
  if (!createOperations.has(operation)) {
    const where = asObject(args.where);
    const existing = where.AND === undefined ? [] : Array.isArray(where.AND) ? where.AND : [where.AND];
    result.where = { ...where, AND: [...existing, filter] };
  }
  if (createOperations.has(operation) || updateOperations.has(operation)) {
    result.data = Array.isArray(args.data)
      ? args.data.map((row) => scopeData(model, row, workspaceId))
      : scopeData(model, args.data, workspaceId);
  }
  if (operation === "upsert") {
    result.create = scopeData(model, args.create, workspaceId);
    result.update = scopeData(model, args.update, workspaceId);
  }
  return result;
}

export type OwnershipLookup = (model: string, where: Args) => Promise<boolean>;

/** Scalar foreign keys also need ownership checks: matching workspaceId alone is insufficient. */
export async function validateWorkspaceReferences(
  model: string, value: unknown, workspaceId: string, lookup: OwnershipLookup,
): Promise<void> {
  assertWorkspaceId(workspaceId);
  const rows = Array.isArray(value) ? value : [value];
  const definition = Prisma.dmmf.datamodel.models.find((entry) => entry.name === model);
  if (!definition) throw new Error("Unsupported tenant model: " + model);
  for (const row of rows) {
    const data = asObject(row);
    const references = [...definition.fields.filter((field) => field.kind === "object"), ...(scalarReferences[model] ?? [])];
    for (const relation of references) {
      const from = relation.relationFromFields ?? [];
      const to = relation.relationToFields ?? [];
      if (!from.length || !from.some((key) => key in data)) continue;
      const where: Args = {};
      let isNull = false;
      for (let index = 0; index < from.length; index++) {
        const key = from[index]!;
        const target = to[index]!;
        const raw = data[key];
        const id = raw !== null && typeof raw === "object" ? asObject(raw).set : raw;
        if (id === null || id === undefined) { isNull = true; break; }
        if (typeof id !== "string" || !id) throw new Error("Invalid workspace reference: " + key);
        where[target] = id;
      }
      if (isNull) {
        if (relationModels.has(model)) throw new Error("Workspace ownership cannot be detached");
        continue;
      }
      if (!await lookup(relation.type, { ...where, AND: [ownershipFilter(relation.type, workspaceId)] })) {
        throw new Error("Related record does not belong to this workspace");
      }
    }
  }
}
