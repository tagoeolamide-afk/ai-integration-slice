import { z } from "zod";
import { config } from "@config";

/**
 * Validates tally.config.ts once at startup (called from env()). A bad value stops the app
 * with the exact path and reason, e.g. "timeouts.jobExpirySeconds: must be longer than…".
 */
const positiveInt = z.number().int().positive();
const geminiThinking = z.enum(["minimal", "low", "medium", "high"]);
const deepseekThinking = z.enum(["off", "low", "medium", "high"]);
const temperature = z.number().min(0).max(2).nullable();

const schema = z
  .object({
    models: z.object({
      ocr: z.string().min(1),
      ocrFallback: z.string(),
      structure: z.string().min(1),
      summary: z.string().min(1),
    }),
    generation: z.object({
      ocr: z.object({ temperature, maxOutputTokens: positiveInt, thinking: geminiThinking }),
      structure: z.object({ temperature, maxOutputTokens: positiveInt, thinking: deepseekThinking }),
      summary: z.object({ temperature, maxOutputTokens: positiveInt, thinking: deepseekThinking }),
    }),
    ocrImage: z.object({ maxEdgePx: z.number().int().min(800), jpegQuality: z.number().int().min(50).max(100) }),
    timeouts: z.object({
      ocrFirstCallMs: positiveInt,
      ocrBackupCallMs: positiveInt,
      deepseekCallMs: positiveInt,
      structureBudgetMs: positiveInt,
      summaryBudgetMs: positiveInt,
      ocrRetryPauseMs: z.number().int().nonnegative(),
      deepseekRetryPauseMs: z.number().int().nonnegative(),
      jobExpirySeconds: positiveInt,
    }),
    rateLimits: z.object({
      geminiRequestsPerMinute: z.number().positive(),
      uploads: z.object({ max: positiveInt, windowMinutes: positiveInt }),
      summaries: z.object({ max: positiveInt, windowMinutes: positiveInt }),
    }),
    retries: z.object({
      invalidOutputRepairs: z.number().int().min(0).max(3),
      receiptAttempts: positiveInt,
      summaryAttempts: positiveInt,
      delaySeconds: z.number().int().nonnegative(),
      backoff: z.boolean(),
      maxDelaySeconds: z.number().int().nonnegative(),
    }),
    concurrency: z.object({
      receipts: positiveInt,
      summaries: positiveInt,
      queuePollSeconds: z.number().min(0.5),
      dbPoolSize: positiveInt,
    }),
    uploads: z.object({ maxFileMB: z.number().positive().max(50), maxFiles: positiveInt.max(50) }),
    ui: z.object({
      pollMs: z.number().int().min(500),
      delayNoticeMs: z.number().int().nonnegative(),
      recentBatches: z.object({ count: z.number().int().min(1).max(10), withinHours: positiveInt }),
    }),
    session: z.object({ days: positiveInt }),
  })
  .superRefine((c, ctx) => {
    const t = c.timeouts;
    // Worst case for one receipt attempt: both OCR calls wait a pacing gap and run to their timeouts
    // (with the pause between them); then structuring's last call starts just before its budget ends
    // and can be followed by its corrected tries (each up to a full call).
    const pacingGapMs = 60_000 / c.rateLimits.geminiRequestsPerMinute;
    const worstMs =
      2 * pacingGapMs + t.ocrFirstCallMs + t.ocrRetryPauseMs + t.ocrBackupCallMs +
      t.structureBudgetMs + t.deepseekRetryPauseMs + t.deepseekCallMs * (1 + c.retries.invalidOutputRepairs);
    if (t.jobExpirySeconds * 1000 <= worstMs)
      ctx.addIssue({
        code: "custom",
        path: ["timeouts", "jobExpirySeconds"],
        message: `must be longer than one worst-case attempt (${Math.ceil(worstMs / 1000)}s), or working jobs get treated as stuck`,
      });
    if (c.rateLimits.uploads.max < c.uploads.maxFiles)
      ctx.addIssue({
        code: "custom",
        path: ["rateLimits", "uploads", "max"],
        message: `must be at least uploads.maxFiles (${c.uploads.maxFiles}), or a full batch could never be uploaded`,
      });
    if (c.retries.maxDelaySeconds < c.retries.delaySeconds)
      ctx.addIssue({ code: "custom", path: ["retries", "maxDelaySeconds"], message: "must be at least retries.delaySeconds" });
  });

let checked = false;

export function checkConfig(): void {
  if (checked) return;
  const parsed = schema.safeParse(config);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration (check app/tally.config.ts):\n${problems}`);
  }
  checked = true;
}
