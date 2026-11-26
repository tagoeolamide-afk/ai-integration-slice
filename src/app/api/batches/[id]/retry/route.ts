import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/session";
import { query, transaction } from "@/server/db";
import { enqueueInTransaction, QUEUES, type ExtractReceiptJob } from "@/server/queue";
import { inTime, RateLimited, take } from "@/server/rate-limit";
import { OUR_SIDE_CODES } from "@/lib/batch-types";

export const runtime = "nodejs";

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status });

/**
 * POST /api/batches/:id/retry  (optional JSON body: { "receiptIds": [...] })
 * "Try again" for receipts that failed on our side (the AI service was down or answered badly).
 * Receipts get one job attempt, so this is how a failed one is re-run: the user decides when.
 *
 * Re-runs every such receipt in the batch, or only the ones listed. Each counts as one receipt
 * against the upload rate limit, checked in the same transaction that resets and re-queues them,
 * so an over-limit request changes nothing. A receipt's earlier attempts are kept: it starts a
 * new run (receipts.run + 1). Refused while the batch has a summary (other than a failed one),
 * because a new result would make that summary out of date.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Your session has ended. Sign in again.");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(404, "not_found", "That batch doesn’t exist.");

  const body = (await req.json().catch(() => null)) as { receiptIds?: unknown } | null;
  const only = Array.isArray(body?.receiptIds)
    ? body.receiptIds.filter((r): r is string => typeof r === "string" && /^[0-9a-f-]{36}$/i.test(r))
    : null;

  const [batch] = await query<{ summary: string | null }>(
    `SELECT s.status AS summary FROM batches b LEFT JOIN summaries s ON s.batch_id = b.id
     WHERE b.id = $1 AND b.user_id = $2`,
    [id, user.id],
  );
  if (!batch) return fail(404, "not_found", "That batch doesn’t exist.");
  if (batch.summary && batch.summary !== "failed")
    return fail(
      409,
      "has_summary",
      "This batch already has a summary, so its receipts can’t be re-run. Upload the receipt in a new batch instead.",
    );

  let receiptIds: string[];
  try {
    receiptIds = await transaction(async (client) => {
      // Reset to a fresh run, but only receipts that really failed on our side (a double click finds none left).
      const res = await client.query<{ id: string }>(
        `UPDATE receipts
            SET status = 'pending', run = run + 1, attempt = 0, retry_reason = NULL,
                failure_code = NULL, failure_message = NULL, error_detail = NULL, ocr_text = NULL,
                started_at = NULL, first_started_at = NULL, finished_at = NULL, updated_at = now()
          WHERE batch_id = $1 AND status = 'failed' AND failure_code = ANY($2::text[])
            AND ($3::uuid[] IS NULL OR id = ANY($3::uuid[]))
          RETURNING id`,
        [id, OUR_SIDE_CODES, only],
      );
      if (res.rowCount === 0) return [];
      await take(client, user.id, "upload", res.rows.length); // throws if over the limit, rolling back the reset
      await enqueueInTransaction<ExtractReceiptJob>(
        client,
        QUEUES.extractReceipt,
        res.rows.map((r) => ({ receiptId: r.id })),
      );
      return res.rows.map((r) => r.id);
    });
  } catch (err) {
    if (!(err instanceof RateLimited)) throw err;
    return NextResponse.json(
      {
        error: {
          code: "rate_limited",
          message: `You’ve processed a lot of receipts in a short time. Try again ${inTime(err.retryAfterSeconds)}.`,
        },
      },
      { status: 429, headers: { "Retry-After": String(err.retryAfterSeconds) } },
    );
  }

  if (receiptIds.length === 0)
    return fail(409, "nothing_to_retry", "There’s nothing to try again: these receipts are already being read or finished.");
  return NextResponse.json({ status: "pending", receiptIds }, { status: 202 });
}
