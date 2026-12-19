import fs from 'node:fs/promises';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { SERVER_ROOT } from './env.js';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  writeLockQueue?: Promise<void>;
};

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/**
 * Serializes critical write transactions in-process for SQLite so multi-step checks
 * and booking/payment/refund state transitions stay race-free and avoid SQLITE_BUSY.
 */
export async function runWriteTx<T>(fn: () => Promise<T>): Promise<T> {
  const prev = globalForPrisma.writeLockQueue ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalForPrisma.writeLockQueue = prev.then(() => current, () => current);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

const NON_DESTRUCTIVE_INDEX_SQL = [
  `CREATE UNIQUE INDEX IF NOT EXISTS "unique_user_email_case_insensitive" ON "hospital_user" (LOWER("email")) WHERE "email" <> ''`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "unique_patient_phone_idx" ON "hospital_user" ("phone") WHERE "role" = 'patient' AND "phone" IS NOT NULL AND "phone" <> ''`,
];

let pragmasInitialized = false;

export async function configureSqlitePragmas(): Promise<void> {
  if (pragmasInitialized) return;
  try {
    await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL');
    await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000');
    await prisma.$executeRawUnsafe('PRAGMA foreign_keys = ON');
    pragmasInitialized = true;
  } catch {
    // Retry on next call if DB wasn't ready
  }
}

export async function ensureDatabaseSchema(): Promise<void> {
  const initSqlPath = path.join(SERVER_ROOT, 'prisma', 'sqlite-init.sql');

  const statements = (sql: string) =>
    sql
      .replace(/^\s*--.*$/gm, '')
      .split(/;\s*(?:\r?\n|$)/)
      .map((statement) => statement.trim())
      .filter(Boolean);

  await runWriteTx(async () => {
    await configureSqlitePragmas();

    const existing = await prisma.$queryRaw<Array<{ name: string }>>`
      SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'hospital_user'
    `;

    if (existing.length === 0) {
      const sql = await fs.readFile(initSqlPath, 'utf-8');
      await prisma.$executeRawUnsafe('PRAGMA foreign_keys = OFF');
      try {
        for (const statement of statements(sql)) {
          await prisma.$executeRawUnsafe(statement);
        }
      } finally {
        await prisma.$executeRawUnsafe('PRAGMA foreign_keys = ON');
      }
    }

    const weeklyColumns = await prisma.$queryRaw<Array<{ name: string }>>`PRAGMA table_info('hospital_weeklyavailability')`;
    if (!weeklyColumns.some(({ name }) => name === 'minutes_per_patient')) {
      await prisma.$executeRaw`ALTER TABLE "hospital_weeklyavailability" ADD COLUMN "minutes_per_patient" INTEGER`;
    }

    for (const ddl of NON_DESTRUCTIVE_INDEX_SQL) {
      await prisma.$executeRawUnsafe(ddl);
    }
  });
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
