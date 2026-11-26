import { z } from "zod";

/**
 * The contracts each model must meet. These zod schemas are the single source of truth:
 *  - the JSON Schema each model is ASKED for is generated from them (jsonSchemaFor, below), and
 *  - every answer is CHECKED against them in our own code before it is used.
 * An answer that doesn't fit gets one corrected try (retries.invalidOutputRepairs in tally.config.ts);
 * after that it is recorded as `invalid_output`, never patched or guessed.
 */

// ---------- Role A: OCR (Gemini) ----------
export const OcrResultSchema = z.object({
  /**
   * One verdict, not two overlapping flags: "receipt" (readable, carry on), "unreadable" (it is or may be a
   * receipt, but the merchant or total can't be read), "not_a_receipt" (clearly something else).
   * A single field can't contradict itself; the old is_receipt + readable pair could (section 6, problems 6 and 15).
   */
  verdict: z.enum(["receipt", "unreadable", "not_a_receipt"]),
  /** When the verdict isn't "receipt": one plain sentence saying what the image shows or what's wrong with it. Shown to the user as written. */
  problem: z.string().nullable(),
  /** Full transcription, top to bottom, preserving line breaks. */
  text: z.string(),
});
export type OcrResult = z.infer<typeof OcrResultSchema>;

// ---------- Role B: structuring (DeepSeek) ----------
const confidence = z.enum(["high", "low"]);
const field = <T extends z.ZodType>(value: T) => z.object({ value: value.nullable(), confidence });

/** Amounts are integers in kobo (₦1 = 100 kobo). */
const kobo = z.number().int().nonnegative();

export const CATEGORIES = [
  "Groceries",
  "Meals",
  "Fuel",
  "Transport",
  "Lodging",
  "Office supplies",
  "Utilities",
  "Airtime & data",
  "Health",
  "Other",
] as const;

export const ExtractionSchema = z.object({
  merchant: field(z.string().min(1)),
  /** ISO date YYYY-MM-DD. */
  date: field(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  category: field(z.enum(CATEGORIES)),
  payment_method: field(z.string().min(1)),
  receipt_number: field(z.string().min(1)),
  currency: z.literal("NGN"),
  line_items: z.array(
    z.object({
      description: z.string().min(1),
      quantity: z.number().positive(),
      unit_kobo: kobo,
      amount_kobo: kobo,
      confidence,
    }),
  ),
  subtotal_kobo: field(kobo),
  tax_kobo: field(kobo),
  total_kobo: field(kobo),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

export const FLAG_KINDS = ["total_mismatch", "low_confidence", "missing_info", "possible_duplicate", "excluded"] as const;

export const SummaryAnalysisSchema = z.object({
  overview: z.string().min(1).max(1200),
  flags: z
    .array(
      z.object({
        kind: z.enum(FLAG_KINDS),
        title: z.string().min(1).max(120),
        detail: z.string().min(1).max(400),
        receipt_ids: z.array(z.string()),
      }),
    )
    .max(8),
});
export type SummaryAnalysis = z.infer<typeof SummaryAnalysisSchema>;

/**
 * The JSON Schema sent to a model, generated from one of the zod schemas above, so what we ask for
 * and what we check can never drift apart. The "$schema" line is dropped: providers don't need it.
 */
export function jsonSchemaFor(schema: z.ZodType): Record<string, unknown> {
  const json: Record<string, unknown> = { ...z.toJSONSchema(schema, { target: "draft-2020-12" }) };
  delete json.$schema;
  return json;
}

/** A failed check as short, readable lines (e.g. "✖ Invalid input → at total_kobo.value"), capped for logs and repair prompts. */
export function describeIssues(error: z.ZodError): string {
  return z.prettifyError(error).slice(0, 1500);
}
