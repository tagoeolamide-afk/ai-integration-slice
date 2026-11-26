import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/session";
import { query, transaction } from "@/server/db";
import { enqueueInTransaction, QUEUES, type SummariseBatchJob } from "@/server/queue";
import { RateLimited, take } from "@/server/rate-limit";
import { getSummaryView } from "@/server/views";

export const runtime = "nodejs";

const fail = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status });

/**
 * POST /api/batches/:id/summary — the user-triggered follow-up action.
 * Queues a background summary job (or re-queues one after a failure) and returns 202 immediately.
 * Rate limited per user (rateLimits.summaries): only a run that is actually queued counts, and
 * one over the limit is refused with 429 and rolled back.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Your session has ended. Sign in again.");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(404, "not_found", "That batch doesn’t exist.");

  const [batch] = await query<{ id: string }>("SELECT id FROM batches WHERE id = $1 AND user_id = $2", [id, user.id]);
  if (!batch) return fail(404, "not_found", "That batch doesn’t exist.");

  const [c] = await query<{ active: string; done: string }>(
    `SELECT count(*) FILTER (WHERE status IN ('pending','processing')) AS active,
            count(*) FILTER (WHERE status = 'done') AS done
     FROM receipts WHERE batch_id = $1`,
    [id],
  );
  if (Number(c.active) > 0)
    return fail(409, "not_ready", "The summary is available once every receipt has finished processing.");
  if (Number(c.done) === 0)
    return fail(
      409,
      "nothing_to_summarise",
      "No receipt in this batch could be read, so there’s nothing to summarise.",
    );

  let queued: boolean;
  try {
    queued = await transaction(async (client) => {
      // Insert or reset to pending — unless a summary is already being written.
      const res = await client.query(
        `INSERT INTO summaries (batch_id, status) VALUES ($1, 'pending')
         ON CONFLICT (batch_id) DO UPDATE
           SET status = 'pending', run = summaries.run + 1, attempt = 0, analysis = NULL, model = NULL,
               failure_code = NULL, failure_message = NULL, error_detail = NULL,
               started_at = NULL, first_started_at = NULL, finished_at = NULL, updated_at = now()
           WHERE summaries.status NOT IN ('pending', 'processing')
         RETURNING batch_id`,
        [id],
      );
      if (res.rowCount === 0) return false; // already running: nothing new queued, nothing counted
      await take(client, user.id, "summary", 1); // throws if over the limit, rolling back the reset above
      await enqueueInTransaction<SummariseBatchJob>(client, QUEUES.summariseBatch, [{ batchId: id }]);
      return true;
    });
  } catch (err) {
    if (!(err instanceof RateLimited)) throw err;
    return NextResponse.json(
      { error: { code: "rate_limited", message: err.userMessage } },
      { status: 429, headers: { "Retry-After": String(err.retryAfterSeconds) } },
    );
  }

  return NextResponse.json({ status: "pending", alreadyQueued: !queued }, { status: 202 });
}

/** GET /api/batches/:id/summary — totals (always) + summary status/analysis (polled while it's being written). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Your session has ended. Sign in again.");
  const view = await getSummaryView(user.id, (await params).id);
  if (!view) return fail(404, "not_found", "That batch doesn’t exist.");
  return NextResponse.json(view, { headers: { "Cache-Control": "no-store" } });
}
