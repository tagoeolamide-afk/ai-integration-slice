import { query } from "@/server/db";
import { summariseBatch, type SummaryInput } from "@/server/ai/deepseek";
import { classifyProviderError, PermanentAiError, TransientAiError } from "@/server/ai/errors";
import { recover } from "@/server/ai/recover";
import { config } from "@config";
import { OUR_SIDE_SUMMARY } from "@/lib/status-copy";
import { ABANDONED_DETAIL } from "@/server/pipeline/extract-receipt";
import { computeTotals } from "@/server/summary/totals";

/**
 * One attempt at a batch summary: code computes totals → DeepSeek writes overview + flags → schema check → save.
 * The summaries row is the job record and always reflects the truth:
 *   processing → done | failed(failure_message for the user, error_detail for us) | processing (retry).
 * Every attempt is also written to summary_attempts, numbered by run (our record; never shown to users).
 */
export async function processSummary(batchId: string, attempt: number, maxAttempts: number): Promise<void> {
  const [row] = await query<{ status: string; run: number }>("SELECT status, run FROM summaries WHERE batch_id = $1", [batchId]);
  if (!row || row.status === "done" || row.status === "failed") return;

  await query(
    `UPDATE summaries SET status = 'processing', attempt = $2, max_attempts = $3, started_at = now(),
       first_started_at = COALESCE(first_started_at, now()), updated_at = now() WHERE batch_id = $1`,
    [batchId, attempt, maxAttempts],
  );
  const started = Date.now();
  let model: string | null = null;
  const log = (outcome: string, stage: string | null, note: string, detail: string | null) =>
    query(
      `INSERT INTO summary_attempts (batch_id, run, n, outcome, stage, note, error_detail, duration_ms, model)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [batchId, row.run, attempt, outcome, stage, note, detail, Date.now() - started, model],
    );

  try {
    const t = await computeTotals(batchId);
    if (t.includedCount === 0)
      throw new PermanentAiError(
        "invalid_output",
        "There’s nothing to summarise: no receipt in this batch could be read.",
        "summary",
      );

    const input: SummaryInput = {
      currency: "NGN",
      total_kobo: t.totalKobo,
      receipts_counted: t.includedCount,
      receipts_in_batch: t.batchCount,
      period: t.period,
      by_category: t.byCategory.map((c) => ({ category: c.category, total_kobo: c.totalKobo, count: c.count })),
      receipts: t.included.map((r) => ({
        id: r.id,
        merchant: r.merchant,
        date: r.date,
        category: r.category,
        total_kobo: r.totalKobo,
        line_items_sum_kobo: r.lineItemsSumKobo,
        low_confidence_fields: r.lowConfidence,
        missing_fields: r.missing,
      })),
      not_counted: t.excluded.map((r) => ({ id: r.id, file_name: r.fileName, reason: r.reason })),
    };

    const { analysis, model: used, repairs } = await recover(
      [
        { label: "DeepSeek", run: () => summariseBatch(input) },
        { label: "DeepSeek (second try)", pauseMs: config.timeouts.deepseekRetryPauseMs, run: () => summariseBatch(input) },
      ],
      { budgetMs: config.timeouts.summaryBudgetMs, tag: "summary" },
    );
    model = used;
    await query(
      `UPDATE summaries SET status = 'done', analysis = $2, model = $3, failure_code = NULL, failure_message = NULL,
              error_detail = NULL, finished_at = now(), updated_at = now() WHERE batch_id = $1`,
      [batchId, JSON.stringify(analysis), model],
    );
    await log(
      "success",
      "summary",
      (attempt > 1 ? `Written on attempt ${attempt}.` : "Written.") +
        (repairs ? " One answer failed the schema check and the corrected try passed." : ""),
      null,
    );
  } catch (raw) {
    const err =
      raw instanceof PermanentAiError || raw instanceof TransientAiError
        ? raw
        : classifyProviderError(raw, "DeepSeek", "summary");
    console.error(`[summary] batch ${batchId} attempt ${attempt}: ${err.message}`);

    if (err instanceof TransientAiError) {
      await log(err.outcome, err.stage, `${err.reason.charAt(0).toUpperCase()}${err.reason.slice(1)}.`, err.message);
      if (attempt < maxAttempts) {
        await query(`UPDATE summaries SET updated_at = now() WHERE batch_id = $1`, [batchId]);
        throw err; // pg-boss retries with backoff; the row stays 'processing'
      }
    } else {
      await log(err.code === "model_unavailable" ? "error" : err.code, err.stage, err.userMessage, err.message);
    }
    const message =
      err instanceof PermanentAiError && err.code !== "model_unavailable" && err.code !== "invalid_output"
        ? err.userMessage
        : OUR_SIDE_SUMMARY;
    const detail = err instanceof TransientAiError ? `All ${maxAttempts} attempts failed. Last error: ${err.message}` : err.message;
    await query(
      `UPDATE summaries SET status = 'failed', failure_code = $2, failure_message = $3, error_detail = $4,
              finished_at = now(), updated_at = now()
       WHERE batch_id = $1`,
      [batchId, err instanceof PermanentAiError ? err.code : "model_unavailable", message, detail],
    );
  }
}

export async function failAbandonedSummary(batchId: string): Promise<void> {
  await query(
    `UPDATE summaries SET status = 'failed', failure_code = 'model_unavailable',
            failure_message = $2, error_detail = $3, finished_at = now(), updated_at = now()
     WHERE batch_id = $1 AND status NOT IN ('done', 'failed')`,
    [batchId, OUR_SIDE_SUMMARY, ABANDONED_DETAIL],
  );
}
