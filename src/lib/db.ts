import { SCHEMA, SCHEMA_VERSION } from "./schema";

/** Runs one SQL statement and returns its rows. */
export type Q = <T>(text: string, params?: unknown[]) => Promise<T[]>;

type Driver = {
  query: Q;
  tx: <T>(fn: (q: Q) => Promise<T>) => Promise<T>;
};

// Survives hot reloads in dev so we never open two connections to the same
// local database.
const g = globalThis as unknown as { __c302db?: Promise<Driver> };

/** One cheap query on cold start; the full schema only runs when it changed. */
async function schemaIsCurrent(query: Q) {
  try {
    const rows = await query<{ value: string }>("SELECT value FROM settings WHERE key = 'schema_version'");
    return rows[0]?.value === SCHEMA_VERSION;
  } catch {
    return false; // tables don't exist yet
  }
}

function databaseUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
}

async function postgresDriver(url: string): Promise<Driver> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 30_000 });

  const query: Q = async <T>(text: string, params?: unknown[]) =>
    (await pool.query(text, params)).rows as T[];

  const tx = async <T>(fn: (q: Q) => Promise<T>) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(async <R>(text: string, params?: unknown[]) =>
        (await client.query(text, params)).rows as R[],
      );
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  };

  if (!(await schemaIsCurrent(query))) {
    // Several serverless instances can cold-start at once; the lock keeps
    // CREATE TABLE IF NOT EXISTS from racing.
    await tx(async (q) => {
      await q("SELECT pg_advisory_xact_lock(30201)");
      await q(SCHEMA);
    });
  }
  return { query, tx };
}

async function localDriver(): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = await PGlite.create(process.env.PGLITE_DIR || ".data/pglite");
  await db.exec(SCHEMA);

  const query: Q = async <T>(text: string, params?: unknown[]) =>
    (await db.query<T>(text, params)).rows;

  const tx = <T>(fn: (q: Q) => Promise<T>) =>
    db.transaction((t) =>
      fn(async <R>(text: string, params?: unknown[]) => (await t.query<R>(text, params)).rows),
    );

  return { query, tx };
}

function driver(): Promise<Driver> {
  if (!g.__c302db) {
    const url = databaseUrl();
    if (!url && process.env.VERCEL) {
      throw new Error(
        "DATABASE_URL is not set. In Vercel, open your project → Storage → connect a Neon database, then redeploy.",
      );
    }
    g.__c302db = (url ? postgresDriver(url) : localDriver()).catch((err) => {
      g.__c302db = undefined;
      throw err;
    });
  }
  return g.__c302db;
}

export const db = {
  query: (async <T>(text: string, params?: unknown[]) => (await driver()).query<T>(text, params)) as Q,
  tx: async <T>(fn: (q: Q) => Promise<T>) => (await driver()).tx(fn),
};
