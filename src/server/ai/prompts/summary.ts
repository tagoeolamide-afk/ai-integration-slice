import type { SummaryInput } from "../deepseek";
import { jsonSchemaFor, SummaryAnalysisSchema } from "../schemas";

/**
 * Role B, second task: batch summary (DeepSeek). Writes the overview and flags from numbers our
 * code already calculated. The model is never asked to add anything up.
 *
 * This file holds the role's system prompt and its fixed request settings, each with a reason.
 * The model, temperature, token cap and thinking level come from tally.config.ts (reasons there).
 */

const SUMMARY_EXAMPLE = {
  overview:
    "You spent ₦61,150.00 across 3 receipts between 14 and 19 November 2026. Fuel was the biggest cost at just over half of the total. Two receipts couldn’t be read and aren’t counted, so the real spend is likely higher.",
  flags: [
    {
      kind: "total_mismatch",
      title: "Mama Ronke’s Kitchen doesn’t add up",
      detail: "The line items come to ₦10,700.00 but the receipt total is ₦11,200.00.",
      receipt_ids: ["<id from input>"],
    },
  ],
};

export const SUMMARY_SYSTEM = `You are an expense analyst. You receive a json description of a batch of Nigerian receipts whose numbers were already calculated by software. Write a short summary for the person who uploaded them.

Output ONLY a json object shaped like this example:
${JSON.stringify(SUMMARY_EXAMPLE, null, 2)}

The object must validate against this JSON Schema:
${JSON.stringify(jsonSchemaFor(SummaryAnalysisSchema))}

Rules:
- Use only facts and numbers from the input. Never invent or recalculate amounts. Money in the input is in kobo: divide by 100 and write naira like ₦18,450.00.
- "overview": 2 to 4 plain sentences: total spent, number of receipts and period, the biggest category or notable pattern. If any receipts are in "not_counted", say so and that the real total may be higher.
- "flags": up to 8 issues worth checking, most important first. Allowed kinds:
  - "excluded": receipts in not_counted (one flag covering them).
  - "total_mismatch": a receipt where line_items_sum_kobo differs from total_kobo (and line_items_sum_kobo > 0).
  - "possible_duplicate": two or more receipts with the same merchant, date and total.
  - "low_confidence": a receipt with low_confidence_fields worth double-checking.
  - "missing_info": a receipt missing something an expense claim usually needs (date, receipt number, VAT).
- Each flag: a short "title" (under 80 characters), a one-sentence "detail", and "receipt_ids" listing only ids that appear in the input.
- If nothing needs flagging, return "flags": [].`;

/** Everything in a DeepSeek summary request except the model and the generation settings. */
export function summaryRequest(input: SummaryInput) {
  return {
    // why: DeepSeek returns valid JSON or blank content, never prose (the system prompt says "json", as JSON mode requires)
    response_format: { type: "json_object" },
    messages: [
      // why: the analyst's rules, the allowed flag kinds, a worked example and the exact schema; our code checks the answer against it
      { role: "system", content: SUMMARY_SYSTEM },
      // why: exact numbers as JSON, so the model reads computed values instead of re-deriving them from prose
      { role: "user", content: `Batch data:\n${JSON.stringify(input)}\nReturn the json object.` },
    ],
  };
}
