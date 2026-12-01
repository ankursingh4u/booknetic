import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

export const professionalInputSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).default(""),
  email: z.string().trim().email("Enter a valid email address"),
  phone: z.string().trim().max(50).optional(),
  timezone: z.string().trim().min(1),
  siteIds: z.array(z.string().min(1)).min(1, "Choose at least one site"),
});
export type ProfessionalInput = z.input<typeof professionalInputSchema>;

type ProfessionalDb = Pick<PrismaClient, "professional">;

export async function createProfessional(db: ProfessionalDb, workspaceId: string, input: ProfessionalInput) {
  const data = professionalInputSchema.parse(input);
  return db.professional.create({ data: { ...data, workspaceId } });
}
