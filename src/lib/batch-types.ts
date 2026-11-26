/** Shapes the batch screens render, as returned by the server (see src/server/views.ts). */

export type ReceiptStatus = "pending" | "processing" | "done" | "failed";

export type FailureCode = "unreadable" | "not_a_receipt" | "model_unavailable" | "invalid_output";

/** Failures on our side (the AI service was down or answered badly), as opposed to a problem with the file.
 *  These show the "on our end" message and can be re-run with "Try again". */
export const OUR_SIDE_CODES: FailureCode[] = ["model_unavailable", "invalid_output"];

/** Whether a receipt can be re-run with "Try again": it failed on our side, and the batch has no summary yet
 *  (a new result would make an existing summary out of date). A failed summary doesn't count. */
export const canTryAgain = (r: Pick<Receipt, "status" | "failure">, summaryStatus: SummaryStatus) =>
  r.status === "failed" &&
  !!r.failure &&
  OUR_SIDE_CODES.includes(r.failure.code) &&
  (summaryStatus === "none" || summaryStatus === "failed");

export type Receipt = {
  id: string;
  fileName: string;
  kind: "image" | "pdf";
  status: ReceiptStatus;
  /**
   * True only when processing has run past 2 minutes and we're on a retry. The UI then shows
   * the "issue on our end" notice. Attempt counts and error reasons never leave the server.
   */
  delayed: boolean;
  failure?: { code: FailureCode; message: string };
  extracted?: { merchant: string; date: string; category: string; totalKobo: number };
};

export type SummaryStatus = "none" | "pending" | "processing" | "done" | "failed";

export type BatchView = {
  id: string;
  uploadedAt: string;
  finishedAt: string | null;
  receipts: Receipt[];
  summaryStatus: SummaryStatus;
  /**
   * Once every receipt has finished: the batch total and how many receipts it counts, from
   * computeTotals (the same numbers the batches list and summary use). Null while still processing.
   */
  totals: { totalKobo: number; counted: number } | null;
  /** Server clock at response time, so elapsed timers don't depend on the viewer's clock. */
  serverNow: number;
};

export type BatchListItem = {
  id: string;
  uploadedAt: string;
  counts: { done: number; processing: number; pending: number; failed: number };
  totalKobo: number | null;
  summary: SummaryStatus;
};
