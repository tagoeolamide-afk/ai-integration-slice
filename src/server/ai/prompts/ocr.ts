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
- "is_receipt": true if this is (or appears to be) a receipt, invoice, or bill showing a purchase, even if it is too blurry to read; false only when it is clearly something else (e.g. a selfie, a landscape, a chat screenshot, a blank page).
- "readable": true only if the merchant and the total amount can be read with confidence. False if blurry, cut off, too dark, or illegible.
- "problem": null when is_receipt and readable are both true; otherwise one short plain-English sentence explaining what is wrong (e.g. "The photo is too blurry to read the total.").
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
