/**
 * Role A: OCR (Gemini). Reads a receipt image/PDF and transcribes it, plus two judgements:
 * is it a receipt, and is it readable. It never interprets amounts.
 *
 * This file holds the role's system prompt and its fixed request settings, each with a reason.
 * The model, temperature, token cap and thinking level come from tally.config.ts (reasons there).
 */

import { jsonSchemaFor, OcrResultSchema } from "../schemas";

export const OCR_SYSTEM = `You are an OCR engine for receipts and invoices from Nigeria (currency: naira, ₦ / NGN).
Transcribe the document exactly as printed. Do not summarise, translate, correct, or invent anything.

Return JSON with:
- "verdict": exactly one of
  - "receipt": a receipt, invoice, or bill showing a purchase, whose merchant and total amount can be read with confidence.
  - "unreadable": it is, or may be, a receipt, invoice, or bill, but the merchant or the total can't be read with confidence (for example blurry, cut off, too dark, or too small). Use this whenever you can't tell what the document is because it can't be read.
  - "not_a_receipt": it can be seen clearly and it is something else (for example a photo of people or places, a screenshot, a blank page).
- "problem": null when the verdict is "receipt". Otherwise one short, factual, plain-English sentence for the person who uploaded it, describing only what you can actually see: what the image shows, or exactly what can't be read and why. Don't guess at causes you can't see. Examples: "This is a photo of people at an event, not a receipt." "The total at the bottom is cut off."
- "text": the full transcription, top to bottom, one printed line per line, keeping numbers, dates and symbols exactly as shown. Empty string if nothing is legible.`;


/** Everything in a Gemini OCR request except the model and the generation settings. */
export function ocrRequest(mimeType: string, fileBase64: string) {
  return {
    contents: [
      {
        role: "user",
        parts: [
          // why: the receipt itself, sent inline: a 10 MB file fits Gemini's inline request limit, so no separate upload step
          { inlineData: { mimeType, data: fileBase64 } },
          // why: every rule lives in the system prompt; the user turn only names the task
          { text: "Transcribe this document." },
        ],
      },
    ],
    config: {
      // why: keeps the role's rules apart from the document being read
      systemInstruction: OCR_SYSTEM,
      // why: Gemini must answer in JSON, never prose
      responseMimeType: "application/json",
      // why: Gemini enforces this schema while it writes; it's generated from the same zod schema our code checks the answer against (schemas.ts)
      responseJsonSchema: jsonSchemaFor(OcrResultSchema),
    },
  };
}
