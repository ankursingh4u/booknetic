import type { PrismaClient } from "@prisma/client";
import { scheduleRuleInputSchema, type ScheduleRuleInput } from "./schema";

type ScheduleRuleDb = PrismaClient;

export async function createScheduleRule(db: ScheduleRuleDb, workspaceId: string, input: ScheduleRuleInput) {
  const data = scheduleRuleInputSchema.parse(input);
  return db.scheduleRule.create({ data: { ...data, workspaceId } });
}

export async function listScheduleRulesForProfessional(db: ScheduleRuleDb, professionalId: string) {
  return db.scheduleRule.findMany({ where: { professionalId } });
}

export async function deleteScheduleRule(db: ScheduleRuleDb, id: string) {
  await db.scheduleRule.delete({ where: { id } });
}
