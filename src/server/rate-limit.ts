import type { PoolClient } from "pg";
import { config } from "@config";
import { query } from "@/server/db";

/**
 * Per-user rate limits on the two endpoints that start AI work (upload, "Summarise").
 * A sliding window over rate_limit_hits: each allowed request records its cost (receipts for an
 * upload, 1 for a summary). Limits live in tally.config.ts → rateLimits.
 *
 * - check(): a read-only early check, so an over-limit upload is refused before files are stored.
 * - take(): the authoritative check, run inside the same transaction that queues the work. A per-user
 *   lock stops two simultaneous requests both slipping under the limit, and if the transaction rolls
 *   back (e.g. saving failed) the hit is rolled back too, so only work that was really queued counts.
 */

export type Action = "upload" | "summary";

const RULES: Record<Action, { max: number; windowMinutes: number }> = {
  upload: config.rateLimits.uploads,
  summary: config.rateLimits.summaries,
};

export class RateLimited extends Error {
  constructor(
    readonly action: Action,
    /** Seconds until the whole request would be allowed (for the Retry-After header). */
    readonly retryAfterSeconds: number,
    /** How much could still be used right now (e.g. 3 more receipts). */
    readonly remaining: number,
    readonly cost: number,
  ) {
    super(`rate limited: ${action}`);
  }

  /** Plain-language message for the screen: what happened and exactly when to try again. */
  get userMessage(): string {
    const when = inTime(this.retryAfterSeconds);
    if (this.action === "summary") return `You’ve run summaries a lot in the last few minutes. Try again ${when}.`;
    const lead = "You’ve uploaded a lot of receipts in a short time.";
    return this.remaining > 0
      ? `${lead} You can upload ${this.remaining} more now, or all ${this.cost} ${when}.`
      : `${lead} You can upload more ${when}.`;
  }
}

export function inTime(seconds: number): string {
  if (seconds < 60) return "in under a minute";
  const minutes = Math.ceil(seconds / 60);
  return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
}

type Run = (text: string, params: unknown[]) => Promise<{ rows: { cost: number; created_at: Date }[] }>;

async function evaluate(run: Run, userId: string, action: Action, cost: number): Promise<RateLimited | null> {
  const { max, windowMinutes } = RULES[action];
  const windowMs = windowMinutes * 60_000;
  const { rows } = await run(
    `SELECT cost, created_at FROM rate_limit_hits
     WHERE user_id = $1 AND action = $2 AND created_at > now() - make_interval(mins => $3)
     ORDER BY created_at`,
    [userId, action, windowMinutes],
  );
  let used = rows.reduce((n, r) => n + r.cost, 0);
  if (used + cost <= max) return null;

  // When will enough of the oldest hits have left the window for this request to fit?
  const remaining = Math.max(0, max - used);
  let freeAt = Date.now();
  for (const r of rows) {
    used -= r.cost;
    freeAt = new Date(r.created_at).getTime() + windowMs;
    if (used + cost <= max) break;
  }
  return new RateLimited(action, Math.max(1, Math.ceil((freeAt - Date.now()) / 1000)), remaining, cost);
}

/** Read-only early check. Returns the refusal, or null if the request currently fits. */
export async function check(userId: string, action: Action, cost: number): Promise<RateLimited | null> {
  return evaluate(async (text, params) => ({ rows: await query(text, params) }), userId, action, cost);
}

/** Authoritative check + record, inside the caller's transaction. Throws RateLimited if over the limit. */
export async function take(client: PoolClient, userId: string, action: Action, cost: number): Promise<void> {
  // Serialise this user's requests for this action until the transaction ends.
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`rate:${userId}:${action}`]);
  const refused = await evaluate((text, params) => client.query(text, params), userId, action, cost);
  if (refused) throw refused;
  const { windowMinutes } = RULES[action];
  await client.query(
    "DELETE FROM rate_limit_hits WHERE user_id = $1 AND action = $2 AND created_at <= now() - make_interval(mins => $3)",
    [userId, action, windowMinutes],
  );
  await client.query("INSERT INTO rate_limit_hits (user_id, action, cost) VALUES ($1, $2, $3)", [userId, action, cost]);
}
