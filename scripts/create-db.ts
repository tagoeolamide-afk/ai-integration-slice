/**
 * Creates the database named in DATABASE_URL if it doesn't exist yet,
 * by connecting to the server's default "postgres" database with the same credentials.
 * Usage: npm run db:setup   (create + migrate)
 */
import { Client } from "pg";
import { loadEnv } from "./load-env";

loadEnv();

async function main() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set in .env.local.");
  if (raw.includes("YOUR_PASSWORD")) throw new Error("Replace YOUR_PASSWORD in DATABASE_URL (.env.local) first.");

  const url = new URL(raw);
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(dbName)) throw new Error(`Unsupported database name: ${dbName}`);

  url.pathname = "/postgres";
  const client = new Client({ connectionString: url.toString() });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(`Couldn't connect to Postgres: ${(err as Error).message}`);
  }
  try {
    const exists = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (exists.rowCount) {
      console.log(`Database "${dbName}" already exists.`);
    } else {
      await client.query(`CREATE DATABASE "${dbName}"`);
      console.log(`Created database "${dbName}".`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
