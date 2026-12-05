# AgroSmart SQLite to PostgreSQL migration files

Files:
- `index.js`: uploaded backend updated to use asynchronous database calls.
- `store.js`: PostgreSQL JSONB storage layer, retaining the existing table names and record payload format.
- `seed.js`: async version of the demo seed script.
- `migrate-sqlite-to-postgres.js`: copies rows from the SQLite backup to PostgreSQL.
- `package.json`: adds the `pg` dependency and migration script.

## Important
Do not replace project files yet. First create a Render PostgreSQL database and obtain its External Database URL for the one-time migration. Keep the URL private and never commit it to GitHub.

The migration script expects the SQLite file at:
`postgres-migration-backup/smart-agro.sqlite`
or accepts a path as its first command-line argument.

Before migration, ensure the SQLite backup is a consistent copy and keep the original database unchanged. After migration, compare each table's SQLite and PostgreSQL record counts.

Set `DATABASE_URL` locally only in the current PowerShell session for the migration. On the Render Node service, set `DATABASE_URL` to the database's Internal Database URL.

`DATABASE_SSL` defaults to TLS enabled. Set `DATABASE_SSL=false` only if your database connection environment specifically requires disabling TLS.

This first pass preserves the existing JSON record format and endpoint response shapes. The backend currently performs whole-dataset read/modify/write operations; for high concurrent usage, move to per-record SQL operations and database constraints in a later optimization.
