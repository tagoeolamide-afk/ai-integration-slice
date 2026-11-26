import { CATEGORIES, ExtractionSchema, jsonSchemaFor } from "../schemas";

/**
 * Role B: structuring (DeepSeek). Turns Gemini's transcription into the receipt schema.
 *
 * This file holds the role's system prompt and its fixed request settings, each with a reason.
 * The model, temperature, token cap and thinking level come from tally.config.ts (reasons there).
 */

const EXAMPLE = {
  merchant: { value: "Lekki Fresh Mart", confidence: "high" },
  date: { value: "2026-11-14", confidence: "high" },
  category: { value: "Groceries", confidence: "high" },
  payment_method: { value: "Card (POS)", confidence: "low" },
  receipt_number: { value: null, confidence: "high" },
  currency: "NGN",
  line_items: [
    { description: "Basmati rice 5kg", quantity: 1, unit_kobo: 1120000, amount_kobo: 1120000, confidence: "high" },
    { description: "Eggs (crate)", quantity: 2, unit_kobo: 92500, amount_kobo: 185000, confidence: "high" },
  ],
  subtotal_kobo: { value: 1305000, confidence: "high" },
  tax_kobo: { value: null, confidence: "high" },
  total_kobo: { value: 1305000, confidence: "high" },
};

export const STRUCTURE_SYSTEM = `You convert an OCR transcription of a Nigerian receipt into structured json.
Output ONLY a json object with exactly these keys, following this example:
${JSON.stringify(EXAMPLE, null, 2)}

The object must validate against this JSON Schema:
${JSON.stringify(jsonSchemaFor(ExtractionSchema))}

Rules:
- Use only what is in the transcription. Never invent values. If a value is not on the receipt, use null with confidence "high".
- confidence is "low" when the text is ambiguous, partly illegible, or you had to infer the value; otherwise "high".
- All money values are integers in kobo (₦1 = 100 kobo). ₦18,450.00 → 1845000. Ignore currency symbols and commas.
- date is ISO format YYYY-MM-DD. Nigerian receipts usually print dates as DD/MM/YYYY.
- category must be exactly one of: ${CATEGORIES.map((c) => `"${c}"`).join(", ")}.
- currency is always "NGN".
- line_items lists each purchased item in order; amount_kobo is the line total, unit_kobo the price per unit.
- tax_kobo is VAT or other tax if printed; subtotal_kobo is the pre-tax subtotal if printed.
- total_kobo is the final amount paid as printed on the receipt (do not recompute it).`;

/** Everything in a DeepSeek structuring request except the model and the generation settings. */
export function structureRequest(ocrText: string) {
  return {
    // why: DeepSeek returns valid JSON or blank content, never prose (its JSON mode needs "json" in the prompt, which the system prompt has)
    response_format: { type: "json_object" },
    messages: [
      // why: the rules, a worked example (as DeepSeek's JSON-mode guide recommends) and the exact schema; DeepSeek can't enforce a schema, so our code checks it
      { role: "system", content: STRUCTURE_SYSTEM },
      // why: the transcription is fenced in """ so text printed on a receipt can't be read as instructions
      { role: "user", content: `Receipt transcription:\n"""\n${ocrText}\n"""\nReturn the json object.` },
    ],
  };
}
