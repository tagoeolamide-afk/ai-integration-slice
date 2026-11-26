import { config } from "@config";
import { PgBoss } from "pg-boss";
import type { PoolClient } from "pg";
import { env } from "./env";

export const QUEUES = {
  extractReceipt: "extract-receipt",
  summariseBatch: "summarise-batch",
} as const;

/** Jobs pg-boss gives up on (e.g. the worker crashed mid-attempt) land here so the receipt is marked failed. */
export const DEAD_LETTER = {
  extractReceipt: "extract-receipt-dead",
  summariseBatch: "summarise-batch-dead",
} as const;

export type ExtractReceiptJob = { receiptId: string };
export type SummariseBatchJob = { batchId: string };

/**
 * Job-level retries, per queue (tally.config.ts → retries).
 * Receipts: 1 attempt, no automatic retry. In-attempt recovery has already tried the backup model,
 * so a failure means a real outage; the user gets "Try again" (POST /api/receipts/:id/retry).
 * Summaries: 3 attempts, exponential backoff from 15s (≈15s, then ≈30s).
 * Only transient errors (timeouts, rate limits, 5xx) are thrown back to pg-boss to retry;
 * permanent outcomes (unreadable, not a receipt, invalid output) are recorded and completed.
 */
const retry = (attempts: number) => ({
  retryLimit: attempts - 1,
  retryDelay: config.retries.delaySeconds,
  retryBackoff: config.retries.backoff,
  retryDelayMax: config.retries.maxDelaySeconds,
});
const RETRY: Record<string, ReturnType<typeof retry>> = {
  [QUEUES.extractReceipt]: retry(config.retries.receiptAttempts),
  [QUEUES.summariseBatch]: retry(config.retries.summaryAttempts),
};
export const MAX_ATTEMPTS = {
  receipt: config.retries.receiptAttempts,
  summary: config.retries.summaryAttempts,
};
/**
 * A job active this long is considered stuck. Covers the worst case of one resilient attempt:
 * OCR (main call 30s + backup call 90s, with pacing) + structuring (≤2 calls plus a corrected try).
 */
export const EXPIRE_SECONDS = config.timeouts.jobExpirySeconds;

const g = globalThis as unknown as { __tallyBoss?: Promise<PgBoss> };

/**
 * Shared pg-boss instance. In the web server it only sends jobs (no maintenance loops);
 * the worker process starts its own instance with supervision on.
 */
export function boss(opts: { worker?: boolean } = {}): Promise<PgBoss> {
  if (!g.__tallyBoss) {
    g.__tallyBoss = (async () => {
      const b = new PgBoss({
        connectionString: env().DATABASE_URL,
        application_name: opts.worker ? "tally-worker" : "tally-web",
        max: opts.worker ? 6 : 3,
        ...(opts.worker ? {} : { supervise: false, schedule: false }),
      });
      b.on("error", (err) => console.error("[queue]", err));
      await b.start();
      for (const key of Object.keys(QUEUES) as (keyof typeof QUEUES)[]) {
        const options = { ...RETRY[QUEUES[key]], expireInSeconds: EXPIRE_SECONDS, deadLetter: DEAD_LETTER[key] };
        await b.createQueue(DEAD_LETTER[key]);
        await b.createQueue(QUEUES[key], options);
        await b.updateQueue(QUEUES[key], options); // keeps an existing queue's settings in sync
      }
      return b;
    })().catch((err) => {
      g.__tallyBoss = undefined; // allow a retry on the next request
      throw err;
    });
  }
  return g.__tallyBoss;
}

/** Enqueue inside an existing transaction, so jobs exist only if the batch was committed. */
export async function enqueueInTransaction<T extends object>(client: PoolClient, queue: string, jobs: T[]) {
  const b = await boss();
  await b.insert(
    queue,
    jobs.map((data) => ({ data, ...RETRY[queue], expireInSeconds: EXPIRE_SECONDS })),
    { db: { executeSql: (text, values) => client.query(text, values as unknown[]) } },
  );
}
