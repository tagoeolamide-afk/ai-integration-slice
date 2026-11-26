import { InvalidOutputError, TransientAiError } from "./errors";

/**
 * In-attempt recovery. The goal is that a receipt succeeds on its FIRST job attempt: a brief
 * provider hiccup (503 "high demand", 429, timeout, dropped connection) is absorbed here,
 * inside the attempt, by trying the next step (another model, or the same one after a pause).
 * Only when every step has failed does the error escape: a summary is then retried by pg-boss, and a
 * receipt fails (retries.receiptAttempts is 1) with a "Try again" for the user.
 *
 * With `budgetMs`, steps stop being started once it has passed, so one attempt can't outlive the job's
 * expiry. Without it, every step runs (OCR: its two calls already have fixed timeouts).
 * Permanent errors (unreadable image, bad credentials, a cut-off answer) are never retried here.
 * An answer that failed the schema check may move on to the next step, at most `invalidRetries`
 * times (used by OCR, where the next step is the backup model).
 */
export async function recover<T>(
  steps: { label: string; run: () => Promise<T>; pauseMs?: number }[],
  {
    budgetMs = Infinity,
    tag,
    invalidRetries = 0,
    onInvalid,
  }: { budgetMs?: number; tag: string; invalidRetries?: number; onInvalid?: () => void },
): Promise<T> {
  const started = Date.now();
  let lastError: unknown;
  let invalidLeft = invalidRetries;
  for (const [i, step] of steps.entries()) {
    if (i > 0) {
      if (Date.now() - started > budgetMs) break;
      if (step.pauseMs) await new Promise((r) => setTimeout(r, step.pauseMs));
    }
    try {
      return await step.run();
    } catch (err) {
      const next = steps[i + 1];
      if (err instanceof InvalidOutputError && invalidLeft > 0 && next) {
        invalidLeft--;
        onInvalid?.();
        console.warn(`[${tag}] ${step.label}'s answer failed the schema check; trying ${next.label}`);
        lastError = err;
        continue;
      }
      if (!(err instanceof TransientAiError)) throw err;
      lastError = err;
      if (next) console.warn(`[${tag}] ${step.label} ${err.reason}; trying ${next.label}`);
    }
  }
  throw lastError;
}
