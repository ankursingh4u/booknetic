import type { PrismaClient } from "@prisma/client";
type BootstrapDb = PrismaClient;

function displayName(domain: string): string {
  return domain.replace(/\.myshopify\.com$/, "").replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

/** Most merchants run one site and one professional — give new workspaces working
 * defaults instead of requiring manual setup before anything is bookable. */
export async function ensureDefaultSiteAndProfessional(db: BootstrapDb, workspaceId: string) {
  const workspace = await db.workspace.findUniqueOrThrow({
    where: { id: workspaceId }, select: { timezone: true, domain: true, email: true },
  });

  let defaultSiteId: string | undefined;
  if ((await db.site.count()) === 0) {
    const site = await db.site.create({ data: { name: "Main location", timezone: workspace.timezone, workspaceId } });
    defaultSiteId = site.id as string;
  }

  if ((await db.professional.count()) === 0) {
    const siteId = defaultSiteId ?? (await db.site.findFirst({ select: { id: true } }))!.id;
    await db.professional.create({
      data: {
        firstName: displayName(workspace.domain), lastName: "",
        email: workspace.email || "owner@" + workspace.domain,
        timezone: workspace.timezone, siteIds: [siteId], workspaceId,
      },
    });
  }

  if ((await db.scheduleRule.count()) === 0) {
    const professionals = await db.professional.findMany({ where: {}, select: { id: true, timezone: true } });
    for (const professional of professionals) {
      await db.scheduleRule.createMany({
        data: [1, 2, 3, 4, 5].map((weekday) => ({
          professionalId: professional.id, weekday, startTime: "09:00", endTime: "17:00", timezone: professional.timezone, workspaceId,
        })),
      });
    }
  }
}
