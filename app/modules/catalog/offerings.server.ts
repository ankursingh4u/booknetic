import type { PrismaClient } from "@prisma/client";
import { offeringInputSchema, type OfferingInput } from "./schema";

export class CatalogError extends Error {}

type CatalogDb = PrismaClient;

async function assertSlugAvailable(db: CatalogDb, slug: string, excludingId?: string) {
  const where: Record<string, unknown> = { slug };
  if (excludingId) where.id = { not: excludingId };
  const collision = await db.offering.findFirst({ where });
  if (collision) throw new CatalogError("This URL name is already used by another offering.");
}

async function linkProfessionals(db: CatalogDb, offeringId: string, professionalIds: string[]) {
  await db.offeringProfessional.deleteMany({ where: { offeringId } });
  if (professionalIds.length) {
    await db.offeringProfessional.createMany({ data: professionalIds.map((professionalId) => ({ offeringId, professionalId })) });
  }
}

export async function listOfferings(db: CatalogDb) {
  return db.offering.findMany({ orderBy: { title: "asc" } });
}

export async function createOffering(db: CatalogDb, workspaceId: string, input: OfferingInput) {
  const { professionalIds, ...data } = offeringInputSchema.parse(input);
  await assertSlugAvailable(db, data.slug);
  const offering = await db.offering.create({ data: { ...data, workspaceId } });
  await linkProfessionals(db, offering.id as string, professionalIds);
  return offering;
}

export async function updateOffering(db: CatalogDb, id: string, input: OfferingInput) {
  const { professionalIds, ...data } = offeringInputSchema.parse(input);
  await assertSlugAvailable(db, data.slug, id);
  const offering = await db.offering.update({ where: { id }, data });
  await linkProfessionals(db, id, professionalIds);
  return offering;
}

export async function setOfferingActive(db: CatalogDb, id: string, active: boolean) {
  return db.offering.update({ where: { id }, data: { active } });
}
