import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { assertWorkspaceId, scopeWorkspaceQuery, validateWorkspaceReferences } from "../tenancy/scope.server";

const globalForPrisma = globalThis as unknown as { booknetic__prisma?: PrismaClient };
const prisma = globalForPrisma.booknetic__prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.booknetic__prisma = prisma;

/** Only pass a workspaceId resolved from a verified Shopify session, never request input. */
export function getWorkspaceDatabase(workspaceId: string): PrismaClient {
  assertWorkspaceId(workspaceId);
  return prisma.$extends({
    name: "booknetic-workspace-isolation",
    query: {
      async $allOperations({ model, operation, args, query }) {
        if (!model) throw new Error("Raw queries require an explicitly scoped repository");
        const scoped = scopeWorkspaceQuery(model, operation, args as Record<string, unknown>, workspaceId);
        const lookup = async (relatedModel: string, where: Record<string, unknown>) => {
          const key = relatedModel.charAt(0).toLowerCase() + relatedModel.slice(1);
          const delegate = (prisma as unknown as Record<string, {
            findFirst(input: { where: Record<string, unknown> }): Promise<unknown>;
          }>)[key];
          if (!delegate) throw new Error("Unsupported related model: " + relatedModel);
          return Boolean(await delegate.findFirst({ where }));
        };
        for (const field of ["data", "create", "update"]) {
          if (field in scoped) await validateWorkspaceReferences(model, scoped[field], workspaceId, lookup);
        }
        return query(scoped as typeof args);
      },
    },
  }) as unknown as PrismaClient;
}

/** Shopify session rows aren't workspace data — they're the SDK's own keyed-by-shop-domain
 * storage, so this is the one place allowed to touch the unscoped client directly. */
export function getSessionTable() {
  return prisma.session;
}

const shopDomain = z.string().regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/);

function assertVerifiedDomain(domain: string) {
  if (!shopDomain.safeParse(domain).success) throw new Error("Invalid Shopify identity");
}

type VerifiedSessionIdentity = {
  shop: string;
  accessToken?: string;
  scope?: string;
  isOnline: boolean;
};

/** Called only from Shopify's afterAuth hook, after session verification. */
export async function syncWorkspaceIdentity(session: VerifiedSessionIdentity) {
  assertVerifiedDomain(session.shop);
  if (session.isOnline) return;
  if (!session.accessToken) throw new Error("Invalid Shopify identity: missing offline access token");
  const identity = { accessToken: session.accessToken, scope: session.scope ?? "" };
  return prisma.workspace.upsert({
    where: { domain: session.shop },
    create: { domain: session.shop, ...identity },
    update: { ...identity, uninstalledAt: null },
  });
}

/** Domain is taken from the verified session; only non-secret fields are returned. */
export async function findWorkspaceIdentity(domain: string) {
  assertVerifiedDomain(domain);
  return prisma.workspace.findUnique({
    where: { domain },
    select: { id: true, domain: true, plan: true, onboardedAt: true, timezone: true },
  });
}
