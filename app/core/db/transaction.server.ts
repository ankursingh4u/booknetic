import { Prisma, type PrismaClient } from "@prisma/client";
import { assertWorkspaceId, scopeWorkspaceQuery, validateWorkspaceReferences } from "../tenancy/scope.server";
import { getRawClient } from "./client.server";

type Delegate = Record<string, (args: Record<string, unknown>) => Promise<unknown>>;

const MODEL_NAMES = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [model.name.charAt(0).toLowerCase() + model.name.slice(1), model.name]),
);

/** Prisma Client Extensions can't be layered onto an already-open transaction client, so this
 * applies the same workspace-isolation interception as getWorkspaceDatabase() by hand, one
 * property access at a time, over the transaction's own connection. */
export function scopeTransactionClient(tx: Prisma.TransactionClient, workspaceId: string): Prisma.TransactionClient {
  assertWorkspaceId(workspaceId);
  const raw = tx as unknown as Record<string, Delegate>;
  const cache = new Map<string, unknown>();
  return new Proxy({} as Prisma.TransactionClient, {
    get(_target, key) {
      if (typeof key !== "string" || key.startsWith("$") || !MODEL_NAMES.has(key)) {
        throw new Error("Only workspace-scoped model operations are available inside a locked transaction");
      }
      if (cache.has(key)) return cache.get(key);
      const model = MODEL_NAMES.get(key)!;
      const wrapped = new Proxy({}, {
        get(_delegate, operation) {
          if (typeof operation !== "string") throw new Error("Invalid model operation");
          return async (args: Record<string, unknown> = {}) => {
            const scoped = scopeWorkspaceQuery(model, operation, args, workspaceId);
            const lookup = async (relatedModel: string, where: Record<string, unknown>) => {
              const relatedKey = relatedModel.charAt(0).toLowerCase() + relatedModel.slice(1);
              return Boolean(await raw[relatedKey]?.findFirst?.({ where }));
            };
            for (const field of ["data", "create", "update"]) {
              if (field in scoped) await validateWorkspaceReferences(model, scoped[field], workspaceId, lookup);
            }
            const method = raw[key]?.[operation];
            if (!method) throw new Error("Unsupported model operation");
            return method.call(raw[key], scoped);
          };
        },
      });
      cache.set(key, wrapped);
      return wrapped;
    },
  });
}

/** Serializes writes per lock key (typically a professionalId) via a Postgres advisory lock held
 * for the transaction's lifetime, so a capacity check-then-insert inside `work` is race-safe. */
export async function runLockedTransaction<T>(
  client: PrismaClient,
  workspaceId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  lockKeys: string[] = [],
): Promise<T> {
  assertWorkspaceId(workspaceId);
  return client.$transaction(async (tx) => {
    for (const key of [...new Set(lockKeys)].sort()) {
      if (!key || key.length > 100) throw new Error("Invalid lock key");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${workspaceId + ":" + key}, 0))`;
    }
    return work(scopeTransactionClient(tx, workspaceId));
  }, { maxWait: 10000, timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

/** Convenience wrapper bound to the app's own Prisma singleton — use this from route/service code.
 * Tests that need an isolated database pass their own client to runLockedTransaction() directly. */
export async function withWorkspaceTransaction<T>(
  workspaceId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  lockKeys: string[] = [],
): Promise<T> {
  return runLockedTransaction(getRawClient(), workspaceId, work, lockKeys);
}
