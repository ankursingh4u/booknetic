import { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { piiEncryptionExtensionArgs } from "../crypto/pii-extension.server";
import { assertWorkspaceId, scopeWorkspaceQuery, validateWorkspaceReferences } from "../tenancy/scope.server";

const globalForPrisma = globalThis as unknown as { booknetic__prisma?: PrismaClient };
/** PII encryption is applied here, on the base singleton, so every consumer inherits it: the raw
 * client, the workspace-scoped client ($extends'd on top of this one below), and the transaction
 * Proxy (scopeTransactionClient), which forwards to the already-extended `tx` this client's own
 * $transaction() produces. */
const prisma = globalForPrisma.booknetic__prisma ?? (new PrismaClient().$extends(piiEncryptionExtensionArgs) as unknown as PrismaClient);
if (process.env.NODE_ENV !== "production") globalForPrisma.booknetic__prisma = prisma;

/** Shared by the top-level client and by scoped transaction clients (app/core/db/transaction.server.ts) —
 * both need the identical workspace-isolation query interception, just applied to a different delegate source. */
export function tenantExtensionArgs(workspaceId: string, delegateSource: Record<string, { findFirst(input: { where: Record<string, unknown> }): Promise<unknown> }>) {
  assertWorkspaceId(workspaceId);
  return {
    name: "booknetic-workspace-isolation",
    query: {
      async $allOperations({ model, operation, args, query }: { model?: string; operation: string; args: unknown; query: (args: unknown) => unknown }) {
        if (!model) throw new Error("Raw queries require an explicitly scoped repository");
        const scoped = scopeWorkspaceQuery(model, operation, args as Record<string, unknown>, workspaceId);
        const lookup = async (relatedModel: string, where: Record<string, unknown>) => {
          const key = relatedModel.charAt(0).toLowerCase() + relatedModel.slice(1);
          const delegate = delegateSource[key];
          if (!delegate) throw new Error("Unsupported related model: " + relatedModel);
          return Boolean(await delegate.findFirst({ where }));
        };
        for (const field of ["data", "create", "update"]) {
          if (field in scoped) await validateWorkspaceReferences(model, scoped[field], workspaceId, lookup);
        }
        return query(scoped);
      },
    },
  };
}

/** Only pass a workspaceId resolved from a verified Shopify session, never request input. */
export function getWorkspaceDatabase(workspaceId: string): PrismaClient {
  return prisma.$extends(tenantExtensionArgs(workspaceId, prisma as unknown as Record<string, { findFirst(input: { where: Record<string, unknown> }): Promise<unknown> }>)) as unknown as PrismaClient;
}

/** Shopify session rows aren't workspace data — they're the SDK's own keyed-by-shop-domain
 * storage, so this is one of the few places allowed to touch the unscoped client directly. */
export function getSessionTable() {
  return prisma.session;
}

/** For the handful of operations that need the raw client directly: advisory-lock transactions
 * (app/core/db/transaction.server.ts) and workspace identity bootstrap below. Never hand this to
 * route code — every other caller must go through getWorkspaceDatabase(). */
export function getRawClient(): PrismaClient {
  return prisma;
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
    select: { id: true, domain: true, plan: true, onboardedAt: true, timezone: true, currency: true },
  });
}
