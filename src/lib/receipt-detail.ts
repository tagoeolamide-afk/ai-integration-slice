/**
 * The result view's shape for one receipt, mapped from the validated extraction (src/server/views.ts).
 * Every field carries a confidence; a field the model couldn't find is null, never guessed.
 */
import type { FailureCode, ReceiptStatus } from "./batch-types";

export type Confidence = "high" | "low";
export type Field<T> = { value: T | null; confidence: Confidence };

export type LineItem = {
  description: string;
  quantity: number;
  unitKobo: number;
  amountKobo: number;
  confidence: Confidence;
};

export type Extraction = {
  merchant: Field<string>;
  date: Field<string>; // display format, e.g. "14 Nov 2026"
  category: Field<string>;
  paymentMethod: Field<string>;
  receiptNumber: Field<string>;
  currency: "NGN";
  lineItems: LineItem[];
  subtotalKobo: Field<number>;
  taxKobo: Field<number>;
  totalKobo: Field<number>;
};

export type ReceiptDetail = {
  id: string;
  batchId: string;
  fileName: string;
  kind: "image" | "pdf";
  mimeType: string;
  sizeLabel: string;
  fileUrl: string;
  status: ReceiptStatus;
  /** See Receipt.delayed in batch-types. */
  delayed: boolean;
  extractedAt?: string;
  extraction?: Extraction;
  failure?: { code: FailureCode; message: string };
  /** Receipt ids in this batch, in upload order (for previous/next). */
  order: string[];
  /** "Try again" is offered: it failed on our side and the batch has no summary yet (canTryAgain). */
  canTryAgain: boolean;
};
