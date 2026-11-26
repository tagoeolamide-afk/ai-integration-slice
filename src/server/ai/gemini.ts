import { FinishReason, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { config } from "@config";
import { env } from "@/server/env";
import { classifyProviderError, InvalidOutputError, outputCapError } from "./errors";
import { recover } from "./recover";
import { ocrRequest } from "./prompts/ocr";
import { describeIssues, OcrResultSchema, type OcrResult } from "./schemas";

/**
 * Role A — OCR client. Calls Gemini with the prompt in ./prompts/ocr.ts, with pacing, fallback
 * and validation. The prompt and the reason for each setting live in that file and in tally.config.ts.
 */

const THINKING = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
} as const;

/**
 * Free-tier pacing: Gemini's free tier allows only a few requests per minute per model.
 * Calls from this process are spaced evenly so a full batch queues instead of hitting 429s.
 */
let nextSlotAt = 0;
async function paced(): Promise<void> {
  const gapMs = 60_000 / config.rateLimits.geminiRequestsPerMinute;
  const now = Date.now();
  const startAt = Math.max(now, nextSlotAt);
  nextSlotAt = startAt + gapMs;
  if (startAt > now) await new Promise((r) => setTimeout(r, startAt - now));
}

let client: GoogleGenAI | null = null;
function gemini(): GoogleGenAI {
  client ??= new GoogleGenAI({ apiKey: env().GEMINI_API_KEY, httpOptions: { timeout: config.timeouts.geminiCallMs } });
  return client;
}


/**
 * One OCR attempt, made resilient so it normally succeeds first time:
 *   primary model → fallback model → primary again.
 * Any transient error (503 overload, 429, timeout, network) moves to the next step; the
 * pacing gap between calls doubles as a short back-off. An answer that fails the schema check
 * also moves on, up to retries.invalidOutputRepairs times. Other permanent errors stop immediately.
 */
export async function ocrReceipt(file: Buffer, mimeType: string): Promise<{ result: OcrResult; model: string; repairs: number }> {
  const { ocr: primary, ocrFallback: fallback }: { ocr: string; ocrFallback: string } = config.models;
  const plan = fallback && fallback !== primary ? [primary, fallback, primary] : [primary, primary];
  let repairs = 0;
  const answer = await recover(
    plan.map((model, i) => ({
      label: model,
      pauseMs: i === 0 ? 0 : config.timeouts.ocrRetryPauseMs,
      run: async () => ({ result: await ocrWith(model, file, mimeType), model }),
    })),
    {
      budgetMs: config.timeouts.ocrBudgetMs,
      tag: "ocr",
      // A failed schema check moves on to the next model: correcting Gemini would mean re-sending the image anyway.
      invalidRetries: config.retries.invalidOutputRepairs,
      onInvalid: () => repairs++,
    },
  );
  return { ...answer, repairs };
}

async function ocrWith(model: string, file: Buffer, mimeType: string): Promise<OcrResult> {
  const gen = config.generation.ocr;
  let raw: string | undefined;
  let finish: FinishReason | undefined;
  await paced();
  try {
    const req = ocrRequest(mimeType, file.toString("base64"));
    const res = await gemini().models.generateContent({
      model,
      contents: req.contents,
      config: {
        ...req.config,
        ...(gen.temperature !== null && { temperature: gen.temperature }),
        maxOutputTokens: gen.maxOutputTokens,
        thinkingConfig: { thinkingLevel: THINKING[gen.thinking] },
      },
    });
    raw = res.text;
    finish = res.candidates?.[0]?.finishReason;
  } catch (err) {
    throw classifyProviderError(err, "Gemini", "ocr");
  }
  // Cut off at the token cap: the fallback model would be cut off at the same cap, so stop here.
  if (finish === FinishReason.MAX_TOKENS) throw outputCapError("Gemini", "ocr", gen.maxOutputTokens);

  // Gemini enforces the schema while it writes, but our own check is the one we trust.
  const check = OcrResultSchema.safeParse(safeJson(raw));
  if (!check.success) throw new InvalidOutputError("ocr", "Gemini", describeIssues(check.error), raw ?? "");
  return check.data;
}

function safeJson(text: string | undefined): unknown {
  if (!text?.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
