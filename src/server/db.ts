import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { config } from "@config";
import { env } from "./env";

// One pool per process; survives Next.js dev hot reloads.
const globalForPool = globalThis as unknown as { __tallyPool?: Pool };

export function pool(): Pool {
  if (!globalForPool.__tallyPool) {
    globalForPool.__tallyPool = new Pool({ connectionString: env().DATABASE_URL, max: config.concurrency.dbPoolSize });
  }
  return globalForPool.__tallyPool;
}

export async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool().query<T>(text, params);
  return res.rows;
}

export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
