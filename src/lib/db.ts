import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  pgPool?: Pool;
  wrappedPgPool?: Pool;
};

const WRITE_SQL_REGEX = /^\s*(INSERT|UPDATE|DELETE)\b/i;

function triggerBackgroundBackupSync() {
  void import("@/lib/backupSync")
    .then((mod) => mod.scheduleBackupSync())
    .catch(() => {});
}

// Roh-Pool ohne Sync-Hook (für interne Backup-Lesevorgänge & BackupConfig)
export function getRawPrimaryPool(): Pool {
  if (globalForPrisma.pgPool) {
    return globalForPrisma.pgPool;
  }

  const rawUrl =
    process.env.DATABASE_URL ||
    "postgresql://postgres:postgres@localhost:5432/postgres";

  const connectionString = rawUrl.replace(/\[|\]/g, "");

  const pool = new Pool({
    connectionString,
    max: 10,
    ssl:
      connectionString.includes("supabase.co") ||
      connectionString.includes("pooler.supabase.com")
        ? { rejectUnauthorized: false }
        : undefined,
  });

  globalForPrisma.pgPool = pool;

  return pool;
}

export function getDbPool(): Pool {
  if (globalForPrisma.wrappedPgPool) {
    return globalForPrisma.wrappedPgPool;
  }

  const rawPool = getRawPrimaryPool();
  const wrapped = new Proxy(rawPool, {
    get(target, prop, receiver) {
      if (prop === "query") {
        return (...args: any[]) => {
          const result = (target.query as any)(...args);
          const sqlText =
            typeof args[0] === "string"
              ? args[0]
              : typeof args[0]?.text === "string"
              ? args[0].text
              : "";
          const isWrite =
            WRITE_SQL_REGEX.test(sqlText) && !sqlText.includes('"BackupConfig"');

          if (isWrite && result && typeof result.then === "function") {
            result.then(() => triggerBackgroundBackupSync()).catch(() => {});
          }
          return result;
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  globalForPrisma.wrappedPgPool = wrapped;
  return wrapped;
}

const DB_SCHEMA_VERSION = "2026-11-28-v13";

export function getPrismaClient(): PrismaClient {
  // Verwirft veraltete gecachte Instanzen bei Schema-Änderungen
  if (
    globalForPrisma.prisma &&
    (globalForPrisma as any)._schemaVersion === DB_SCHEMA_VERSION &&
    (globalForPrisma.prisma as any).auto &&
    (globalForPrisma.prisma as any).webLink &&
    (globalForPrisma.prisma as any).monteurNotiz
  ) {
    return globalForPrisma.prisma;
  }

  const pool = getRawPrimaryPool();
  const adapter = new PrismaPg(pool);
  const client = new PrismaClient({ adapter });

  globalForPrisma.prisma = client;
  (globalForPrisma as any)._schemaVersion = DB_SCHEMA_VERSION;

  return client;
}

const PRISMA_WRITE_METHODS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

function wrapPrismaDelegate(delegate: any) {
  if (!delegate || (typeof delegate !== "object" && typeof delegate !== "function")) {
    return delegate;
  }
  return new Proxy(delegate, {
    get(target, prop) {
      const value = target[prop];
      if (typeof value === "function" && typeof prop === "string" && PRISMA_WRITE_METHODS.has(prop)) {
        return (...args: any[]) => {
          const res = value.apply(target, args);
          if (res && typeof res.then === "function") {
            res.then(() => triggerBackgroundBackupSync()).catch(() => {});
          }
          return res;
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

// Proxy stellt sicher, dass db immer eine aktuelle Instanz verwendet und Schreibvorgänge live gespiegelt werden
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getPrismaClient();
    const value = (client as any)[prop];

    if (
      typeof prop === "string" &&
      (prop === "$executeRaw" || prop === "$executeRawUnsafe" || prop === "$transaction") &&
      typeof value === "function"
    ) {
      return (...args: any[]) => {
        const res = value.apply(client, args);
        if (res && typeof res.then === "function") {
          res.then(() => triggerBackgroundBackupSync()).catch(() => {});
        }
        return res;
      };
    }

    if (typeof prop === "string" && !prop.startsWith("$") && value && typeof value === "object") {
      return wrapPrismaDelegate(value);
    }

    return typeof value === "function" ? value.bind(client) : value;
  },
});
