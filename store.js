const { Pool } = require("pg");
const crypto = require("crypto");

const TABLES = [
  "users", "farms", "recommendations", "tasks", "complaints", "scans",
  "pendingSignups", "marketPrices", "financeEntries", "contacts"
];

let pool;

function getPool() {
  if (pool) return pool;

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required for PostgreSQL");
  }

  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ssl: process.env.DATABASE_SSL === "false"
      ? false
      : { rejectUnauthorized: false }
  });

  pool.on("error", (error) => {
    console.error("Unexpected PostgreSQL pool error:", error);
  });

  return pool;
}

function normalizeData(data = {}) {
  const result = {};
  for (const table of TABLES) {
    result[table] = Array.isArray(data[table]) ? data[table] : [];
  }
  return result;
}

async function initializeDatabase() {
  const db = getPool();
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    for (const table of TABLES) {
      await client.query(`
        CREATE TABLE IF NOT EXISTS ${table} (
          id TEXT PRIMARY KEY,
          payload JSONB NOT NULL,
          position BIGSERIAL
        )
      `);
      await client.query(`
        CREATE INDEX IF NOT EXISTS ${table}_position_idx
        ON ${table} (position)
      `);
    }

    await client.query("COMMIT");
    return db;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function readData() {
  const db = getPool();
  const result = {};

  for (const table of TABLES) {
    const { rows } = await db.query(
      `SELECT payload FROM ${table} ORDER BY position ASC`
    );
    result[table] = rows.map((row) =>
      typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload
    );
  }

  return normalizeData(result);
}

async function writeData(data) {
  const db = getPool();
  const records = normalizeData(data);
  const client = await db.connect();

  try {
    await client.query("BEGIN");
    // Serializes write transactions so two writes do not mutate tables at once.
    await client.query("SELECT pg_advisory_xact_lock($1)", [741852963]);

    for (const table of TABLES) {
      const existingResult = await client.query(
        `SELECT id, payload FROM ${table}`
      );
      const existing = new Map(
        existingResult.rows.map((row) => [
          row.id,
          JSON.stringify(typeof row.payload === "string"
            ? JSON.parse(row.payload)
            : row.payload)
        ])
      );

      const keep = [];

      for (const item of records[table]) {
        const id = String(item.id || `${table}_${crypto.randomUUID()}`);
        const payload = JSON.stringify({ ...item, id });
        keep.push(id);

        if (existing.get(id) !== payload) {
          await client.query(
            `INSERT INTO ${table} (id, payload)
             VALUES ($1, $2::jsonb)
             ON CONFLICT (id)
             DO UPDATE SET payload = EXCLUDED.payload`,
            [id, payload]
          );
        }
      }

      if (keep.length) {
        await client.query(
          `DELETE FROM ${table} WHERE NOT (id = ANY($1::text[]))`,
          [keep]
        );
      } else {
        await client.query(`DELETE FROM ${table}`);
      }
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  TABLES,
  initializeDatabase,
  readData,
  writeData,
  closeDatabase
};
