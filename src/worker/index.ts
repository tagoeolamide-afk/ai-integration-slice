/**
 * Background worker: `npm run worker`
 * Runs separately from the web server. Picks receipt jobs off the pg-boss queue and runs
 * the two-model pipeline, and batch summaries. Concurrency comes from tally.config.ts.
 */
import { loadEnv } from "../../scripts/load-env";

loadEnv();

async function main() {
  // Imported after env is loaded
  const { boss, QUEUES, DEAD_LETTER, MAX_ATTEMPTS } = await import("@/server/queue");
  const { processReceipt, failAbandonedReceipt } = await import("@/server/pipeline/extract-receipt");
  const { processSummary, failAbandonedSummary } = await import("@/server/pipeline/summarise-batch");
  const { env } = await import("@/server/env");
  const { config } = await import("@config");

  env(); // fail fast with a clear message if .env.local is incomplete

  // Exactly one worker at a time. Gemini free-tier pacing lives in this process, and a second
  // (possibly stale) worker would grab jobs with its own pacing and its own copy of the code.
  // The lock is held by a dedicated connection and released automatically when the process exits.
  const { pool } = await import("@/server/db");
  const lockConn = await pool().connect();
  const [{ locked }] = (await lockConn.query<{ locked: boolean }>("SELECT pg_try_advisory_lock(7221001) AS locked")).rows;
  if (!locked) {
    console.error("[worker] another worker is already running. Stop it first (only one worker may run at a time).");
    process.exit(1);
  }

  const b = await boss({ worker: true });

  await b.work<{ receiptId: string }>(
    QUEUES.extractReceipt,
    { batchSize: 1, localConcurrency: config.concurrency.receipts, pollingIntervalSeconds: config.concurrency.queuePollSeconds },
    async ([job]) => {
      await processReceipt(job.data.receiptId, job.retryCount + 1, MAX_ATTEMPTS.receipt);
    },
  );

  await b.work<{ receiptId: string }>(DEAD_LETTER.extractReceipt, { batchSize: 1 }, async ([job]) => {
    await failAbandonedReceipt(job.data.receiptId);
  });

  await b.work<{ batchId: string }>(
    QUEUES.summariseBatch,
    { batchSize: 1, localConcurrency: config.concurrency.summaries, pollingIntervalSeconds: config.concurrency.queuePollSeconds },
    async ([job]) => {
      await processSummary(job.data.batchId, job.retryCount + 1, MAX_ATTEMPTS.summary);
    },
  );

  await b.work<{ batchId: string }>(DEAD_LETTER.summariseBatch, { batchSize: 1 }, async ([job]) => {
    await failAbandonedSummary(job.data.batchId);
  });

  console.log(
    `[worker] ready · OCR: ${config.models.ocr} (fallback ${config.models.ocrFallback}) · structuring: ${config.models.structure} · summary: ${config.models.summary} · attempts: receipts ${MAX_ATTEMPTS.receipt}, summaries ${MAX_ATTEMPTS.summary}`,
  );

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} received, finishing current jobs…`);
    await b.stop({ graceful: true, timeout: 30_000 });
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[worker] failed to start:", err instanceof Error ? err.message : err);
  process.exit(1);
});
