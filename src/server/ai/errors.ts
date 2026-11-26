/**
 * Every AI failure is one of two kinds:
 *  - Transient: may succeed if tried again (timeout, rate limit, 5xx, network). Thrown → pg-boss retries.
 *  - Permanent: the same input will fail the same way (unreadable image, not a receipt, output
 *    that breaks the schema, bad credentials). Recorded once, never retried.
 */
export type FailureCode = "unreadable" | "not_a_receipt" | "model_unavailable" | "invalid_output";
export type AttemptOutcome = "timeout" | "no_response" | "error";

export class TransientAiError extends Error {
  constructor(
    readonly outcome: AttemptOutcome,
    /** Short phrase for the UI: "Attempt 1 {reason}. Trying again…" */
    readonly reason: string,
    readonly stage: "ocr" | "structure" | "summary",
    detail?: string,
  ) {
    super(detail ?? reason);
  }
}

export class PermanentAiError extends Error {
  constructor(
    readonly code: FailureCode,
    /** Shown to the user as-is. */
    readonly userMessage: string,
    readonly stage: "ocr" | "structure" | "summary",
    detail?: string,
  ) {
    super(detail ?? userMessage);
  }
}

/**
 * The answer was JSON (or not) but failed our schema check. Carries the answer and the exact
 * problems so the model can be asked once to correct it before the receipt is failed.
 */
export class InvalidOutputError extends PermanentAiError {
  constructor(
    stage: "ocr" | "structure" | "summary",
    provider: "Gemini" | "DeepSeek",
    readonly issues: string,
    readonly answer: string,
  ) {
    super(
      "invalid_output",
      "The model’s answer didn’t match the expected format, so it was discarded instead of guessed at.",
      stage,
      `${provider} output failed the schema check: ${issues.replace(/\s+/g, " ")}`, // full list (capped at 1,500 chars by describeIssues): this is what error_detail stores
    );
  }
}

/**
 * The model's answer hit the output token cap and was cut off. Permanent, because the same input
 * with the same cap is cut off the same way, so a retry only wastes time. The log names the setting to raise.
 */
export function outputCapError(provider: "Gemini" | "DeepSeek", stage: "ocr" | "structure" | "summary", cap: number) {
  const setting = `generation.${stage}.maxOutputTokens`;
  return new PermanentAiError(
    "invalid_output",
    `The answer hit the ${cap.toLocaleString("en-US")}-token output cap and was cut off, so it was not retried. Raise ${setting} in tally.config.ts.`,
    stage,
    `${provider} hit the output cap (${setting} = ${cap}); answer cut off`,
  );
}

const TRANSIENT_STATUS =new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

/** Maps an SDK/network error to transient vs permanent, with honest wording. */
export function classifyProviderError(err: unknown, provider: "Gemini" | "DeepSeek", stage: "ocr" | "structure" | "summary") {
  if (err instanceof TransientAiError || err instanceof PermanentAiError) return err;

  const e = err as { name?: string; status?: number; code?: string; message?: string };
  const msg = e?.message ?? String(err);
  const status = typeof e?.status === "number" ? e.status : undefined;

  const isTimeout =
    e?.name === "AbortError" ||
    e?.name === "TimeoutError" ||
    e?.name === "APIConnectionTimeoutError" ||
    /timed? ?out|timeout/i.test(msg);
  if (isTimeout) return new TransientAiError("timeout", "timed out", stage, `${provider}: ${msg}`);

  if (status === 429) return new TransientAiError("error", `hit ${provider}’s rate limit`, stage, msg);
  if (status && TRANSIENT_STATUS.has(status))
    return new TransientAiError("no_response", `got an error from ${provider} (${status})`, stage, msg);

  const isNetwork =
    e?.name === "APIConnectionError" ||
    /fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|network/i.test(msg);
  if (isNetwork) return new TransientAiError("no_response", `couldn’t reach ${provider}`, stage, msg);

  if (status === 401 || status === 403)
    return new PermanentAiError(
      "model_unavailable",
      `The AI service (${provider}) rejected our credentials, so nothing was extracted. This is a problem on our side, not with your receipt.`,
      stage,
      msg,
    );
  if (status === 402)
    return new PermanentAiError(
      "model_unavailable",
      `The AI service (${provider}) account is out of credit, so nothing was extracted. This is a problem on our side, not with your receipt.`,
      stage,
      msg,
    );

  return new PermanentAiError(
    "model_unavailable",
    `The AI service (${provider}) refused the request${status ? ` (${status})` : ""}, so nothing was extracted.`,
    stage,
    msg,
  );
}
