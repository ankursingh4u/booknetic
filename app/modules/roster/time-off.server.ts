import type { PrismaClient } from "@prisma/client";

type TimeOffDb = Pick<PrismaClient, "leaveRequest">;

export async function requestTimeOff(db: TimeOffDb, workspaceId: string, professionalId: string, startAt: Date, endAt: Date, reason?: string) {
  if (endAt <= startAt) throw new Error("endAt must be after startAt");
  return db.leaveRequest.create({ data: { workspaceId, professionalId, startAt, endAt, reason: reason ?? null } });
}

export async function listTimeOffForProfessional(db: TimeOffDb, professionalId: string) {
  return db.leaveRequest.findMany({ where: { professionalId } });
}

export async function setTimeOffStatus(db: TimeOffDb, id: string, status: "APPROVED" | "REJECTED") {
  return db.leaveRequest.update({ where: { id }, data: { status } });
}
