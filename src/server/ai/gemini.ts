import { FinishReason, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { config } from "@config";
import { env } from "@/server/env";
import { classifyProviderError, InvalidOutputError, outputCapError } from "./errors";
import { recover } from "./recover";
import { prepareForOcr } from "./prepare-image";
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
  client ??= new GoogleGenAI({ apiKey: env().GEMINI_API_KEY }); // timeouts are set per call (ocrWith)
  return client;
}


/**
 * One OCR attempt, made resilient so it normally succeeds first time. At most two calls:
 *   main model → backup model, each with its own timeout.
 * The main model gets ocrFirstCallMs; if it's overloaded (503, 429, network) or slow, the backup (an older
 * Gemini generation with its own capacity) gets one call of ocrBackupCallMs. If that is slow too, the
 * receipt fails "on our end" and the user can press Try again, rather than waiting minutes. An answer that fails the
 * schema check also moves to the backup, up to retries.invalidOutputRepairs times. Other permanent
 * errors stop immediately. With no backup configured, the main model gets the second call.
 * The image is shrunk first (prepare-image.ts): on a slow connection, upload time dominates a call.
 */
export async function ocrReceipt(file: Buffer, mimeType: string): Promise<{ result: OcrResult; model: string; repairs: number }> {
  const { ocr: primary, ocrFallback: fallback }: { ocr: string; ocrFallback: string } = config.models;
  const { ocrFirstCallMs, ocrBackupCallMs, ocrRetryPauseMs } = config.timeouts;
  const plan = [
    { model: primary, timeoutMs: ocrFirstCallMs },
    { model: fallback && fallback !== primary ? fallback : primary, timeoutMs: ocrBackupCallMs },
  ];
  // Shrink once; both calls send the same small copy
  const image = await prepareForOcr(file, mimeType);
  if (image.note) console.log(`[ocr] ${image.note}`);
  let repairs = 0;
  const answer = await recover(
    plan.map(({ model, timeoutMs }, i) => ({
      label: model,
      pauseMs: i === 0 ? 0 : ocrRetryPauseMs,
      run: async () => ({ result: await ocrWith(model, image.data, image.mimeType, timeoutMs), model }),
    })),
    {
      tag: "ocr",
      // A failed schema check moves on to the next model: correcting Gemini would mean re-sending the image anyway.
      invalidRetries: config.retries.invalidOutputRepairs,
      onInvalid: () => repairs++,
    },
  );
  return { ...answer, repairs };
}

async function ocrWith(model: string, file: Buffer, mimeType: string, timeoutMs: number): Promise<OcrResult> {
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
        // why: per call, so the backup can wait longer than the main model (see ocrReceipt)
        httpOptions: { timeout: timeoutMs },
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
