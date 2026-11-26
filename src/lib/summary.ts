/**
 * Batch summary = two parts with different sources:
 *  - totals: calculated by our code from the extracted receipts (deterministic, never AI)
 *  - analysis: written by the Analyst model (DeepSeek) as structured output, schema-validated
 * If the analysis fails, totals are still shown — they don't depend on it.
 */
import type { SummaryStatus } from "./batch-types";

export type CategoryTotal = { category: string; totalKobo: number; count: number };

export type SummaryTotals = {
  totalKobo: number;
  includedCount: number;
  batchCount: number;
  periodLabel: string;
  byCategory: CategoryTotal[];
  included: { id: string; merchant: string; date: string; category: string; totalKobo: number }[];
  excluded: { id: string; fileName: string; reason: string }[];
};

export type FlagKind = "total_mismatch" | "low_confidence" | "missing_info" | "possible_duplicate" | "excluded";

export type Flag = { kind: FlagKind; title: string; detail: string; receiptIds: string[] };

export type SummaryAnalysis = {
  overview: string;
  flags: Flag[];
  generatedAt: string;
  durationLabel: string;
};

export type SummaryView = {
  batchId: string;
  uploadedAt: string;
  status: SummaryStatus;
  /** See Receipt.delayed in batch-types. */
  delayed: boolean;
  /** True while receipts are still pending/processing (summary not yet allowed). */
  receiptsActive: boolean;
  totals: SummaryTotals;
  analysis: SummaryAnalysis | null;
  failureMessage: string | null;
  startedAt: number | null;
  serverNow: number;
};
