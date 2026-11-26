/** Shapes the batch screens render, as returned by the server (see src/server/views.ts). */

export type ReceiptStatus = "pending" | "processing" | "done" | "failed";

export type FailureCode = "unreadable" | "not_a_receipt" | "model_unavailable" | "invalid_output";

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
