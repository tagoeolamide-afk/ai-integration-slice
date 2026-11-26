import { query } from "@/server/db";
import { getFile } from "@/server/storage";
import { ocrReceipt } from "@/server/ai/gemini";
import { structureReceipt } from "@/server/ai/deepseek";
import { classifyProviderError, PermanentAiError, TransientAiError } from "@/server/ai/errors";
import { recover } from "@/server/ai/recover";
import { config } from "@config";
import { OUR_SIDE_RECEIPT } from "@/lib/status-copy";

/**
 * One attempt at one receipt:  file → Gemini OCR → DeepSeek structuring → schema check → save.
 * The receipts row is the job record and always reflects the truth:
 *   processing (attempt n) → done | failed(code, failure_message for the user, error_detail for us) | processing (attempt n+1)
 * Every attempt is also written to receipt_attempts with its outcome and real error (our record; never shown to users).
 * Throws only for transient failures with attempts left, which tells pg-boss to retry (receipts get one
 * attempt by default: retries.receiptAttempts). Attempts are numbered within a run; "Try again" starts a new run.
 */

type ReceiptRow = { id: string; status: string; storage_key: string; mime_type: string; file_name: string; run: number };

type AttemptModels = { ocr: string | null; structure: string | null };

/** Recorded on the attempt when an answer failed the schema check and its corrected try passed. */
const repairNote = (n: number) =>
  n === 0 ? "" : ` ${n === 1 ? "One answer" : `${n} answers`} failed the schema check and the corrected try passed.`;

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? "" : ".");

export async function processReceipt(receiptId: string, attempt: number, maxAttempts: number): Promise<void> {
  const [receipt] = await query<ReceiptRow>(
    "SELECT id, status, storage_key, mime_type, file_name, run FROM receipts WHERE id = $1",
    [receiptId],
  );
  if (!receipt || receipt.status === "done" || receipt.status === "failed") return; // deleted or already settled

  await query(
    `UPDATE receipts SET status = 'processing', attempt = $2, max_attempts = $3, started_at = now(),
         first_started_at = COALESCE(first_started_at, now()), updated_at = now()
     WHERE id = $1`,
    [receiptId, attempt, maxAttempts],
  );

  const started = Date.now();
  let ocrText: string | null = null;
  // The models that actually answered (recorded on the attempt; the backup may have stepped in)
  const models: AttemptModels = { ocr: null, structure: null };

  try {
    const file = await getFile(receipt.storage_key).catch(() => {
      throw new PermanentAiError(
        "model_unavailable",
        "The uploaded file couldn’t be found on the server, so nothing was extracted.",
        "ocr",
      );
    });

    // Role A: OCR
    const { result: ocr, model: ocrModel, repairs: ocrRepairs } = await ocrReceipt(file, receipt.mime_type);
    models.ocr = ocrModel;
    ocrText = ocr.text || null;
    // One verdict from the model, so the label can't contradict the reason. The user sees the model's own
    // description of what it saw, with nothing added that assumes what the image is.
    if (ocr.verdict === "not_a_receipt")
      throw new PermanentAiError(
        "not_a_receipt",
        ocr.problem ? sentence(ocr.problem) : "This doesn’t look like a receipt.",
        "ocr",
      );
    if (ocr.verdict === "unreadable" || !ocr.text.trim())
      throw new PermanentAiError(
        "unreadable",
        ocr.problem ? sentence(ocr.problem) : "The merchant or the total couldn’t be read.",
        "ocr",
      );

    // Role B: structuring
    const { extraction, model: structureModel, repairs: structureRepairs } = await recover(
      [
        { label: "DeepSeek", run: () => structureReceipt(ocr.text) },
        { label: "DeepSeek (second try)", pauseMs: config.timeouts.deepseekRetryPauseMs, run: () => structureReceipt(ocr.text) },
      ],
      { budgetMs: config.timeouts.structureBudgetMs, tag: "structure" },
    );
    models.structure = structureModel;

    await query(
      `UPDATE receipts SET status = 'done', ocr_text = $2, extraction = $3, retry_reason = NULL,
              failure_code = NULL, failure_message = NULL, error_detail = NULL, finished_at = now(), updated_at = now()
       WHERE id = $1`,
      [receiptId, ocr.text, JSON.stringify(extraction)],
    );
    await logAttempt(
      receiptId,
      receipt.run,
      attempt,
      "success",
      "structure",
      (attempt > 1 ? `Read successfully on attempt ${attempt}.` : "Read successfully.") + repairNote(ocrRepairs + structureRepairs),
      Date.now() - started,
      models,
      null,
    );
  } catch (raw) {
    const err =
      raw instanceof PermanentAiError || raw instanceof TransientAiError
        ? raw
        : raw instanceof Error && /^(Gemini|DeepSeek)/.test(raw.message)
          ? classifyProviderError(raw, "Gemini", "ocr")
          : new TransientAiError("error", "hit an unexpected error", "ocr", String((raw as Error)?.message ?? raw));
    const ms = Date.now() - started;
    console.error(`[extract] ${receipt.file_name} attempt ${attempt}: ${err.message}`);

    if (err instanceof PermanentAiError) {
      const outcome = err.code === "model_unavailable" ? "error" : err.code;
      const note =
        err.code === "unreadable" || err.code === "not_a_receipt"
          ? `${err.userMessage} Not retried, since the same file gives the same result.`
          : err.userMessage;
      await logAttempt(receiptId, receipt.run, attempt, outcome, err.stage, note, ms, models, err.message);
      const userMessage = err.code === "unreadable" || err.code === "not_a_receipt" ? err.userMessage : OUR_SIDE_RECEIPT;
      await markFailed(receiptId, err.code, userMessage, err.message, ocrText);
      return;
    }

    // Transient
    await logAttempt(receiptId, receipt.run, attempt, err.outcome, err.stage, `${sentence(err.reason)}`, ms, models, err.message);
    if (attempt < maxAttempts) {
      await query(
        `UPDATE receipts SET status = 'processing', attempt = $2, retry_reason = $3, started_at = NULL, updated_at = now()
         WHERE id = $1`,
        [receiptId, attempt + 1, err.reason],
      );
      throw err; // pg-boss schedules the next attempt with backoff
    }
    await markFailed(
      receiptId,
      "model_unavailable",
      OUR_SIDE_RECEIPT,
      maxAttempts === 1 ? err.message : `All ${maxAttempts} attempts failed. Last error: ${err.message}`,
      ocrText,
    );
  }
}

/** Safety net for jobs pg-boss gave up on without our handler settling them (e.g. worker crash). */
export async function failAbandonedReceipt(receiptId: string): Promise<void> {
  await query(
    `UPDATE receipts SET status = 'failed', failure_code = 'model_unavailable',
            failure_message = $2, error_detail = $3, finished_at = now(), updated_at = now()
     WHERE id = $1 AND status NOT IN ('done', 'failed')`,
    [receiptId, OUR_SIDE_RECEIPT, ABANDONED_DETAIL],
  );
}

/** Recorded when the job queue gives up on a job our handler never settled (worker stopped or crashed mid-attempt). */
export const ABANDONED_DETAIL =
  "The job queue gave up without a result: the worker stopped or crashed during the last attempt, or it ran past timeouts.jobExpirySeconds.";

/** `message` is what the user sees; `detail` is the real error, for us. */
async function markFailed(receiptId: string, code: string, message: string, detail: string, ocrText: string | null) {
  await query(
    `UPDATE receipts SET status = 'failed', failure_code = $2, failure_message = $3, error_detail = $4, ocr_text = $5,
            extraction = NULL, finished_at = now(), updated_at = now()
     WHERE id = $1`,
    [receiptId, code, message, detail, ocrText],
  );
}

async function logAttempt(
  receiptId: string,
  run: number,
  n: number,
  outcome: string,
  stage: string,
  note: string,
  durationMs: number,
  models: AttemptModels,
  errorDetail: string | null,
) {
  await query(
    `INSERT INTO receipt_attempts (receipt_id, run, n, outcome, stage, note, duration_ms, ocr_model, structure_model, error_detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [receiptId, run, n, outcome, stage, note, durationMs, models.ocr, models.structure, errorDetail],
  );
}
