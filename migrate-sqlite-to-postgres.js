require("dotenv").config({ quiet: true });
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { Pool } = require("pg");

const TABLES = [
  "users", "farms", "recommendations", "tasks", "complaints", "scans",
  "pendingSignups", "marketPrices", "financeEntries", "contacts"
];

async function main() {
  const sqlitePath = path.resolve(
    process.argv[2] || path.join(__dirname, "postgres-migration-backup", "smart-agro.sqlite")
  );

  if (!process.env.DATABASE_URL) {
    throw new Error("Set DATABASE_URL to the PostgreSQL External Database URL before running migration.");
  }

  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  const pg = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 2,
    ssl: process.env.DATABASE_SSL === "false"
      ? false
      : { rejectUnauthorized: false }
  });

  const client = await pg.connect();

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

      const rows = sqlite.prepare(
        `SELECT id, payload FROM ${table} ORDER BY rowid ASC`
      ).all();

      for (let i = 0; i < rows.length; i++) {
        const parsed = JSON.parse(rows[i].payload);
        await client.query(
          `INSERT INTO ${table} (id, payload, position)
           VALUES ($1, $2::jsonb, $3)
           ON CONFLICT (id)
           DO UPDATE SET payload = EXCLUDED.payload`,
          [rows[i].id, JSON.stringify(parsed), i + 1]
        );
      }

      await client.query(`
        SELECT setval(
          pg_get_serial_sequence('${table}', 'position'),
          COALESCE((SELECT MAX(position) FROM ${table}), 1),
          EXISTS (SELECT 1 FROM ${table})
        )
      `);

      console.log(`${table}: migrated ${rows.length} records`);
    }

    await client.query("COMMIT");

    console.log("\nMigration completed. PostgreSQL record counts:");
    for (const table of TABLES) {
      const result = await client.query(`SELECT COUNT(*)::int AS count FROM ${table}`);
      console.log(`${table}: ${result.rows[0].count}`);
    }
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pg.end();
    sqlite.close();
  }
}

main().catch((error) => {
  console.error("SQLite to PostgreSQL migration failed:", error);
  process.exit(1);
});

