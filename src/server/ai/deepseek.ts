import OpenAI from "openai";
import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { config } from "@config";
import { env } from "@/server/env";
import type { z } from "zod";
import { classifyProviderError, InvalidOutputError, outputCapError, TransientAiError } from "./errors";
import { repairMessages } from "./prompts/repair";
import { structureRequest } from "./prompts/structure";
import { summaryRequest } from "./prompts/summary";
import { describeIssues, ExtractionSchema, SummaryAnalysisSchema, type Extraction, type SummaryAnalysis } from "./schemas";

/**
 * Role B — DeepSeek client: structuring and the batch summary. Prompts live in ./prompts/,
 * and the reason for each setting is in those files and in tally.config.ts.
 * DeepSeek's JSON mode guarantees JSON, not our schema (its schema-enforcing "strict" mode is a beta
 * feature on a separate URL), so every answer is checked with zod in askForJson(). One that fails gets
 * one corrected try with the exact problems; if that fails too it's recorded as `invalid_output`.
 *
 * SDK: DeepSeek has no official JS/Node SDK. Its API is OpenAI-compatible, and DeepSeek's docs
 * direct you to the official `openai` SDK with DeepSeek's base URL, which is what this does (see README).
 */

type Generation = { temperature: number | null; maxOutputTokens: number; thinking: "off" | "low" | "medium" | "high" };

/** Turns a role's settings from tally.config.ts into DeepSeek request fields. */
function generationParams(g: Generation) {
  return {
    ...(g.temperature !== null && { temperature: g.temperature }),
    max_tokens: g.maxOutputTokens,
    // DeepSeek-specific fields, passed through by the OpenAI SDK.
    ...(g.thinking === "off"
      ? { thinking: { type: "disabled" } }
      : { thinking: { type: "enabled" }, reasoning_effort: g.thinking }),
  };
}

let client: OpenAI | null = null;
export function deepseek(): OpenAI {
  client ??= new OpenAI({
    apiKey: env().DEEPSEEK_API_KEY,
    baseURL: env().DEEPSEEK_BASE_URL,
    timeout: config.timeouts.deepseekCallMs,
    maxRetries: 0, // retries are owned by the job queue so every attempt is recorded
  });
  return client;
}


type Stage = "structure" | "summary";
type JsonRequest = { response_format: { type: string }; messages: { role: string; content: string }[] };

/**
 * Asks DeepSeek for JSON, then checks it against `schema` in our own code.
 *  - Cut off at the token cap: fail now (the same cap would cut it off again).
 *  - Blank answer: transient (DeepSeek's documented JSON-mode hiccup); the caller's recover() retries.
 *  - Fails the schema: ask again in the same conversation with the exact problems, up to
 *    retries.invalidOutputRepairs times; then InvalidOutputError (the defined graceful failure).
 */
async function askForJson<T>(
  stage: Stage,
  model: string,
  gen: Generation,
  request: JsonRequest,
  schema: z.ZodType<T>,
): Promise<{ data: T; repairs: number }> {
  const messages = [...request.messages];
  for (let repairs = 0; ; repairs++) {
    const params = { model, ...generationParams(gen), ...request, messages } as unknown as ChatCompletionCreateParamsNonStreaming;
    let content: string | null | undefined;
    let finish: string | null | undefined;
    try {
      const res = await deepseek().chat.completions.create(params);
      content = res.choices[0]?.message?.content;
      finish = res.choices[0]?.finish_reason;
    } catch (err) {
      throw classifyProviderError(err, "DeepSeek", stage);
    }
    // Cut off at the token cap (thinking counts toward it): retrying with the same cap fails the same way.
    if (finish === "length") throw outputCapError("DeepSeek", stage, gen.maxOutputTokens);
    if (!content?.trim()) throw new TransientAiError("no_response", "got an empty answer from DeepSeek", stage);

    let json: unknown = null;
    try {
      json = JSON.parse(content);
    } catch {
      // not JSON at all: fails the schema check below
    }
    const check = schema.safeParse(json);
    if (check.success) return { data: check.data, repairs };

    const issues = describeIssues(check.error);
    if (repairs >= config.retries.invalidOutputRepairs) throw new InvalidOutputError(stage, "DeepSeek", issues, content);
    console.warn(`[${stage}] answer failed the schema check; asking DeepSeek to correct it:\n${issues}`);
    messages.push(...repairMessages(content, issues));
  }
}

export async function structureReceipt(ocrText: string): Promise<{ extraction: Extraction; model: string; repairs: number }> {
  const model = config.models.structure;
  const { data, repairs } = await askForJson("structure", model, config.generation.structure, structureRequest(ocrText), ExtractionSchema);
  return { extraction: data, model, repairs };
}

// ---------------------------------------------------------------------------------------------
// Role B (second task) — batch summary. DeepSeek only sees numbers our code already computed,
// and writes an overview + flags. Totals are never asked of the model.
// ---------------------------------------------------------------------------------------------

export type SummaryInput = {
  currency: "NGN";
  total_kobo: number;
  receipts_counted: number;
  receipts_in_batch: number;
  period: { from: string | null; to: string | null };
  by_category: { category: string; total_kobo: number; count: number }[];
  receipts: {
    id: string;
    merchant: string;
    date: string | null;
    category: string;
    total_kobo: number;
    line_items_sum_kobo: number;
    low_confidence_fields: string[];
    missing_fields: string[];
  }[];
  not_counted: { id: string; file_name: string; reason: string }[];
};


export async function summariseBatch(input: SummaryInput): Promise<{ analysis: SummaryAnalysis; model: string; repairs: number }> {
  const model = config.models.summary;
  const { data, repairs } = await askForJson("summary", model, config.generation.summary, summaryRequest(input), SummaryAnalysisSchema);

  // Flags may only point at receipts in this batch.
  const known = new Set([...input.receipts.map((r) => r.id), ...input.not_counted.map((r) => r.id)]);
  const flags = data.flags
    .map((f) => ({ ...f, receipt_ids: f.receipt_ids.filter((id) => known.has(id)) }))
    .filter((f) => f.receipt_ids.length > 0);
  return { analysis: { ...data, flags }, model, repairs };
}
