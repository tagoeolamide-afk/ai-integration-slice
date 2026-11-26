/**
 * Read models for the screens. Every function is scoped to the signed-in user's own batches
 * and returns exactly the shape a screen renders (types in src/lib).
 */
import { config } from "@config";
import { query } from "@/server/db";
import { ExtractionSchema, SummaryAnalysisSchema } from "@/server/ai/schemas";
import { computeTotals } from "@/server/summary/totals";
import { canTryAgain, type BatchListItem, type BatchView, type FailureCode, type Receipt, type ReceiptStatus, type SummaryStatus } from "@/lib/batch-types";
import type { ReceiptDetail } from "@/lib/receipt-detail";
import { DELAY_NOTICE_MS, OUR_SIDE_RECEIPT, OUR_SIDE_SUMMARY } from "@/lib/status-copy";
import type { SummaryView } from "@/lib/summary";
import { formatBytes } from "@/lib/upload-rules";

// ---------- formatting (Lagos time) ----------
const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Africa/Lagos",
});
const timeOnly = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "Africa/Lagos",
});
const fmtDateTime = (d: Date) => dateTime.format(d);
const fmtTime = (d: Date) => timeOnly.format(d);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-14" → "14 Nov 2026" (no timezone shifting: it's a calendar date). */
export function fmtIsoDate(iso: string | null): string | null {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : iso;
}
function periodLabel(from: string | null, to: string | null): string {
  if (!from || !to) return "Dates not found";
  if (from === to) return fmtIsoDate(from)!;
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  if (fy === ty && fm === tm) return `${fd} – ${td} ${MONTHS[tm - 1]} ${ty}`;
  if (fy === ty) return `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]} ${ty}`;
  return `${fmtIsoDate(from)} – ${fmtIsoDate(to)}`;
}
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const kindOf = (mime: string): "image" | "pdf" => (mime === "application/pdf" ? "pdf" : "image");

// ---------- batches list ----------
export async function listBatches(userId: string): Promise<BatchListItem[]> {
  const rows = await query<{
    id: string;
    created_at: Date;
    done: string;
    processing: string;
    pending: string;
    failed: string;
    summary: SummaryStatus | null;
  }>(
    `SELECT b.id, b.created_at,
            count(r.*) FILTER (WHERE r.status = 'done')       AS done,
            count(r.*) FILTER (WHERE r.status = 'processing') AS processing,
            count(r.*) FILTER (WHERE r.status = 'pending')    AS pending,
            count(r.*) FILTER (WHERE r.status = 'failed')     AS failed,
            s.status AS summary
     FROM batches b
     LEFT JOIN receipts r ON r.batch_id = b.id
     LEFT JOIN summaries s ON s.batch_id = b.id
     WHERE b.user_id = $1
     GROUP BY b.id, s.status
     ORDER BY b.created_at DESC`,
    [userId],
  );

  return Promise.all(
    rows.map(async (r) => {
      const counts = {
        done: Number(r.done),
        processing: Number(r.processing),
        pending: Number(r.pending),
        failed: Number(r.failed),
      };
      const settled = counts.processing + counts.pending === 0;
      const totalKobo = settled && counts.done > 0 ? (await computeTotals(r.id)).totalKobo : null;
      return { id: r.id, uploadedAt: fmtDateTime(r.created_at), counts, totalKobo, summary: r.summary ?? "none" };
    }),
  );
}

// ---------- status wording (shared) ----------
/** Long-running AND on a retry. Before 2 minutes a retry is invisible: the user just sees "Processing". */
function isDelayed(status: string, attempt: number, firstStartedAt: Date | null): boolean {
  return (
    (status === "pending" || status === "processing") &&
    attempt > 1 &&
    !!firstStartedAt &&
    Date.now() - firstStartedAt.getTime() >= DELAY_NOTICE_MS
  );
}

/** The user's own file problems keep their specific message; anything on our side gets one plain sentence. */
function failureOf(r: { failure_code: FailureCode | null; failure_message: string | null }) {
  const code = r.failure_code ?? "model_unavailable";
  const theirs = code === "unreadable" || code === "not_a_receipt";
  return { code, message: theirs && r.failure_message ? r.failure_message : OUR_SIDE_RECEIPT };
}

// ---------- one batch (processing screen) ----------
type ReceiptRow = {
  id: string;
  file_name: string;
  mime_type: string;
  status: ReceiptStatus;
  attempt: number;
  first_started_at: Date | null;
  failure_code: FailureCode | null;
  failure_message: string | null;
  extraction: unknown;
  finished_at: Date | null;
};

async function ownedBatch(userId: string, batchId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) return null;
  const [b] = await query<{ id: string; created_at: Date }>(
    "SELECT id, created_at FROM batches WHERE id = $1 AND user_id = $2",
    [batchId, userId],
  );
  return b ?? null;
}

export async function getBatchView(userId: string, batchId: string): Promise<BatchView | null> {
  const batch = await ownedBatch(userId, batchId);
  if (!batch) return null;

  const rows = await query<ReceiptRow>(
    `SELECT id, file_name, mime_type, status, attempt, first_started_at,
            failure_code, failure_message, extraction, finished_at
     FROM receipts WHERE batch_id = $1 ORDER BY position`,
    [batchId],
  );
  const [summary] = await query<{ status: SummaryStatus }>("SELECT status FROM summaries WHERE batch_id = $1", [
    batchId,
  ]);

  const receipts: Receipt[] = rows.map((r) => {
    const base: Receipt = {
      id: r.id,
      fileName: r.file_name,
      kind: kindOf(r.mime_type),
      status: r.status,
      delayed: isDelayed(r.status, r.attempt, r.first_started_at),
    };
    if (r.status === "failed") base.failure = failureOf(r);
    if (r.status === "done") {
      const x = ExtractionSchema.safeParse(r.extraction);
      if (x.success)
        base.extracted = {
          merchant: x.data.merchant.value ?? r.file_name,
          date: fmtIsoDate(x.data.date.value) ?? "Date not found",
          category: x.data.category.value ?? "Other",
          totalKobo: x.data.total_kobo.value ?? 0,
        };
    }
    return base;
  });

  const settled = rows.length > 0 && rows.every((r) => r.status === "done" || r.status === "failed");
  const lastFinish = settled
    ? rows.reduce<Date | null>((m, r) => (r.finished_at && (!m || r.finished_at > m) ? r.finished_at : m), null)
    : null;
  const totals = settled && receipts.some((r) => r.status === "done") ? await computeTotals(batch.id) : null;

  return {
    id: batch.id,
    uploadedAt: fmtDateTime(batch.created_at),
    finishedAt: lastFinish ? fmtTime(lastFinish).slice(0, 5) : null,
    receipts,
    summaryStatus: summary?.status ?? "none",
    totals: totals && { totalKobo: totals.totalKobo, counted: totals.includedCount },
    serverNow: Date.now(),
  };
}

/** The upload screen's cards: the user's newest batches from the last few hours (config.ui.recentBatches), newest first. */
export async function getRecentBatchViews(userId: string): Promise<BatchView[]> {
  const { count, withinHours } = config.ui.recentBatches;
  const rows = await query<{ id: string }>(
    `SELECT id FROM batches
     WHERE user_id = $1 AND created_at > now() - make_interval(hours => $2)
     ORDER BY created_at DESC LIMIT $3`,
    [userId, withinHours, count],
  );
  const views = await Promise.all(rows.map((r) => getBatchView(userId, r.id)));
  return views.filter((v): v is BatchView => v !== null);
}

// ---------- one receipt (result screen) ----------
export async function getReceiptDetail(
  userId: string,
  batchId: string,
  receiptId: string,
): Promise<ReceiptDetail | null> {
  const batch = await ownedBatch(userId, batchId);
  if (!batch || !/^[0-9a-f-]{36}$/i.test(receiptId)) return null;

  const [r] = await query<ReceiptRow & { size_bytes: number }>(
    `SELECT id, file_name, mime_type, size_bytes, status, attempt, first_started_at,
            failure_code, failure_message, extraction, finished_at
     FROM receipts WHERE id = $1 AND batch_id = $2`,
    [receiptId, batchId],
  );
  if (!r) return null;

  const order = (
    await query<{ id: string }>("SELECT id FROM receipts WHERE batch_id = $1 ORDER BY position", [batchId])
  ).map((o) => o.id);
  const detail: ReceiptDetail = {
    id: r.id,
    batchId,
    fileName: r.file_name,
    kind: kindOf(r.mime_type),
    mimeType: r.mime_type,
    sizeLabel: formatBytes(r.size_bytes),
    fileUrl: `/api/receipts/${r.id}/file`,
    status: r.status,
    delayed: isDelayed(r.status, r.attempt, r.first_started_at),
    order,
    canTryAgain: false,
  };

  if (r.status === "failed") {
    detail.failure = failureOf(r);
    const [summary] = await query<{ status: SummaryStatus }>("SELECT status FROM summaries WHERE batch_id = $1", [batchId]);
    detail.canTryAgain = canTryAgain(detail, summary?.status ?? "none");
  }

  if (r.status === "done") {
    const parsed = ExtractionSchema.safeParse(r.extraction);
    if (parsed.success) {
      const x = parsed.data;
      detail.extraction = {
        merchant: x.merchant,
        date: { value: fmtIsoDate(x.date.value), confidence: x.date.confidence },
        category: x.category,
        paymentMethod: x.payment_method,
        receiptNumber: x.receipt_number,
        currency: "NGN",
        lineItems: x.line_items.map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unitKobo: l.unit_kobo,
          amountKobo: l.amount_kobo,
          confidence: l.confidence,
        })),
        subtotalKobo: x.subtotal_kobo,
        taxKobo: x.tax_kobo,
        totalKobo: x.total_kobo,
      };
    }
    if (r.finished_at) detail.extractedAt = fmtDateTime(r.finished_at);
  }
  return detail;
}

/** Storage key + mime for serving the original file, only to its owner. */
export async function getReceiptFile(userId: string, receiptId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(receiptId)) return null;
  const [row] = await query<{ storage_key: string; mime_type: string; file_name: string }>(
    `SELECT r.storage_key, r.mime_type, r.file_name FROM receipts r JOIN batches b ON b.id = r.batch_id
     WHERE r.id = $1 AND b.user_id = $2`,
    [receiptId, userId],
  );
  return row ?? null;
}

// ---------- summary screen ----------
export async function getSummaryView(userId: string, batchId: string): Promise<SummaryView | null> {
  const batch = await ownedBatch(userId, batchId);
  if (!batch) return null;

  const t = await computeTotals(batchId);
  const [s] = await query<{
    status: SummaryStatus;
    attempt: number;
    analysis: unknown;
    failure_message: string | null;
    started_at: Date | null;
    first_started_at: Date | null;
    finished_at: Date | null;
  }>(
    "SELECT status, attempt, analysis, failure_message, started_at, first_started_at, finished_at FROM summaries WHERE batch_id = $1", [
    batchId,
  ]);

  let analysis: SummaryView["analysis"] = null;
  if (s?.status === "done") {
    const parsed = SummaryAnalysisSchema.safeParse(s.analysis);
    if (parsed.success)
      analysis = {
        overview: parsed.data.overview,
        flags: parsed.data.flags.map((f) => ({
          kind: f.kind,
          title: f.title,
          detail: f.detail,
          receiptIds: f.receipt_ids,
        })),
        generatedAt: s.finished_at ? fmtDateTime(s.finished_at) : "",
        durationLabel:
          s.first_started_at && s.finished_at ? seconds(s.finished_at.getTime() - s.first_started_at.getTime()) : "",
      };
  }

  return {
    batchId,
    uploadedAt: fmtDateTime(batch.created_at),
    status: s?.status ?? "none",
    delayed: s ? isDelayed(s.status, s.attempt, s.first_started_at) : false,
    receiptsActive: !t.settled,
    totals: {
      totalKobo: t.totalKobo,
      includedCount: t.includedCount,
      batchCount: t.batchCount,
      periodLabel: periodLabel(t.period.from, t.period.to),
      byCategory: t.byCategory,
      included: t.included.map((r) => ({
        id: r.id,
        merchant: r.merchant,
        date: fmtIsoDate(r.date) ?? "—",
        category: r.category,
        totalKobo: r.totalKobo,
      })),
      excluded: t.excluded,
    },
    analysis,
    failureMessage: s?.status === "failed" ? OUR_SIDE_SUMMARY : null,
    startedAt: s?.first_started_at ? s.first_started_at.getTime() : null,
    serverNow: Date.now(),
  };
}
