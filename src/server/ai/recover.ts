import { InvalidOutputError, TransientAiError } from "./errors";

/**
 * In-attempt recovery. The goal is that a receipt succeeds on its FIRST job attempt: a brief
 * provider hiccup (503 "high demand", 429, timeout, dropped connection) is absorbed here,
 * inside the attempt, by trying the next step (another model, or the same one after a pause).
 * Only when every step has failed does the error escape to pg-boss, which schedules attempt 2.
 *
 * Steps stop being started once `budgetMs` has passed, so one attempt can't outlive the job's expiry.
 * Permanent errors (unreadable image, bad credentials, a cut-off answer) are never retried here.
 * An answer that failed the schema check may move on to the next step, at most `invalidRetries`
 * times (used by OCR, where the next step is the backup model).
 */
export async function recover<T>(
  steps: { label: string; run: () => Promise<T>; pauseMs?: number }[],
  { budgetMs, tag, invalidRetries = 0, onInvalid }: { budgetMs: number; tag: string; invalidRetries?: number; onInvalid?: () => void },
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
