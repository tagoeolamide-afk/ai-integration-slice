/**
 * Tally configuration: every value you might want to change, in one place.
 * Each value says what it does and, after "why:", the reason it has this value.
 *
 * - Secrets (API keys, DB password, session secret) are NOT here. They live in .env.local.
 * - System prompts and fixed request settings live in src/server/ai/prompts/ (also with reasons).
 * - This file is plain data, safe to import from both the server and the browser.
 * - It is checked at startup (src/server/config-check.ts), so a bad value stops the app
 *   with a clear message instead of failing later.
 * - Changing a value: edit it here, then restart `npm run dev` and `npm run worker`.
 */
export const config = {
  /** Which model does which job (see README → "AI providers and SDKs"). */
  models: {
    /** Gemini: reads the receipt image/PDF into text. why: the fastest, cheapest Gemini that reads images and PDFs; works on the free tier. */
    ocr: "gemini-3.5-flash-lite",
    /** Gemini: tried within the same attempt when `ocr` is busy or slow. why: an older generation with its own capacity. The previous
     *  backup (gemini-3.5-flash) was overloaded at the same moment as the main model (2026-11-26: a one-word request hit a 504 after 39s),
     *  so it only made failures slower. The 2.5 models are closed to new keys; 3.1-flash-lite read our test receipt and non-receipt correctly. */
    ocrFallback: "gemini-3.1-flash-lite",
    /** DeepSeek: turns the OCR text into the receipt schema. why: a text-only mapping task, so a cheap, fast model with a reliable JSON mode is enough. */
    structure: "deepseek-flash",
    /** DeepSeek: writes the batch overview and flags. why: our code does the maths, so the model only writes words; kept separate so it can change alone. */
    summary: "deepseek-flash",
  },

  /** How each model is asked to answer. `temperature: null` means it isn't sent. */
  generation: {
    /** Gemini thinking levels: "minimal" | "low" | "medium" | "high". */
    ocr: {
      temperature: 0, // why: transcription must be faithful, so no creative variation
      maxOutputTokens: 8192, // why: a long receipt is ~2–3k tokens of text plus a little thinking; headroom without allowing a runaway answer
      thinking: "minimal", // why: copying text needs little reasoning, and less thinking answers sooner. Tested 2026-11-26: still gave the right verdict for a receipt (2.2s) and a photo of people (7.0s)
    },
    /** DeepSeek thinking: "off", or a reasoning effort "low" | "medium" | "high". */
    structure: {
      temperature: 0, // why: the same receipt text should give the same fields every time
      maxOutputTokens: 4000, // why: a 30-item receipt in this JSON shape is ~2k tokens; JSON mode blanks a cut-off answer, so leave room
      thinking: "off", // why: a direct mapping task; thinking adds time and cost without better fields
    },
    summary: {
      temperature: null, // why: not sent, because DeepSeek ignores temperature in thinking mode ("Has no effect in thinking mode", API docs)
      maxOutputTokens: 6000, // why: thinking tokens count toward this cap (tested 2026-11-25), so it covers the thinking plus a ~1k-token answer
      thinking: "low", // why: a little reasoning helps spot duplicates and mismatches across receipts; DeepSeek's default "high" is slower than a short summary needs
    },
  },

  /** How a receipt image is prepared before it's sent for OCR. The stored original is never changed. */
  ocrImage: {
    /** Longest side, in pixels, of the copy sent to Gemini. why: every OCR call uploads the whole image, and on a slow
     *  connection (measured 23–39 KB/s on 2026-11-26) a 2 MB photo took 57–94s just to upload. 2000px still keeps
     *  receipt text sharp; a 4000px phone photo becomes ~400 KB. */
    maxEdgePx: 2000,
    /** JPEG quality of the resized copy. why: 85 keeps small print crisp at about a tenth of a PNG's size. */
    jpegQuality: 85,
  },

  /** How long things may take. One attempt = OCR budget + structuring budget, and must fit inside the job expiry. */
  timeouts: {
    /** The first OCR call (main model) gives up after this long. why: a healthy OCR call takes 2–7s (measured 2026-11-26); past 20s the
     *  request is almost certainly stuck in an overloaded queue, so the backup model takes over. */
    ocrFirstCallMs: 20_000,
    /** The backup OCR call gets this long. why: if the backup is also this slow, Gemini is having a real problem. Waiting longer (it was
     *  90s) kept the user watching a spinner for nearly 2 minutes before the same failure; failing at about 50s and offering "Try again" is more honest. */
    ocrBackupCallMs: 30_000,
    /** A single DeepSeek call gives up after this long. why: structuring takes ~3–5s and summaries ~10–20s; 45s catches hangs without cutting off a slow but healthy call. */
    deepseekCallMs: 45_000,
    /** Within one attempt, no new structuring call starts after this long. why: allows a full first call (45s) and still starting the second. */
    structureBudgetMs: 50_000,
    /** Within one attempt, no new summary call starts after this long. why: same as structuring: a full first call plus a second chance. */
    summaryBudgetMs: 50_000,
    /** Pause before switching OCR model inside an attempt. why: a short breather; the free-tier pacing already spaces the calls. */
    ocrRetryPauseMs: 2_000,
    /** Pause before DeepSeek's second call inside an attempt. why: "high demand" spikes are brief, and a few seconds is often enough. */
    deepseekRetryPauseMs: 3_000,
    /** A job still running after this long is treated as stuck. why: comfortably longer than the worst-case attempt (checked at startup), so a slow attempt is never mistaken for a stuck one. */
    jobExpirySeconds: 300,
  },

  /** Rate limits: the provider's limit we respect, and our own per-user limits on the endpoints that start AI work. */
  rateLimits: {
    /** Gemini calls per minute from the worker. why: the free-tier limit is ~5/min; spacing calls stops a full batch hitting 429 errors. Raise if billing is enabled. */
    geminiRequestsPerMinute: 5,
    /** Receipts one user may upload per window (an upload uses one per file). Must be at least uploads.maxFiles.
     *  why: three full batches; at 5 Gemini calls a minute, 30 receipts is ~6 minutes of work, so the limit roughly matches what we can process. */
    uploads: { max: 30, windowMinutes: 10 },
    /** Summaries one user may start per window. why: plenty to re-run after a failure, but no endless loop of AI calls. */
    summaries: { max: 10, windowMinutes: 10 },
  },

  /** Retries. `invalidOutputRepairs` happens inside an attempt; the rest are job-level, used only after in-attempt recovery has failed. */
  retries: {
    /** When an answer fails the schema check: corrected tries before the receipt or summary fails (0 = fail at once).
     *  DeepSeek is shown its answer and the exact problems; Gemini OCR moves to the backup model.
     *  why: one bad answer is usually a one-off that a targeted correction fixes in seconds; a second bad answer means the input itself is the problem. */
    invalidOutputRepairs: 1,
    /** Job attempts per receipt (1 = no automatic retry). why: one try is the benchmark. Within that try, OCR already gets the main model
     *  and a patient backup call, and structuring gets two calls. If all of that fails, the provider is having a real outage, and repeating
     *  the whole job only multiplies calls and makes the user wait minutes for the same result (tested 2026-11-26: 3 attempts = 6 calls,
     *  ~6 min). The receipt fails honestly instead, and the user can press "Try again", which counts against the upload rate limit. */
    receiptAttempts: 1,
    /** Job attempts per summary (1 = no automatic retry). why: one try is the goal; two more cover a short outage. A summary is one call
     *  per attempt (not a chain of models), and the summary screen shows its progress while it waits. */
    summaryAttempts: 3,
    /** Wait before the next attempt (summaries). why: rate-limit errors ask for roughly 15–20s before retrying. */
    delaySeconds: 15,
    /** Double the wait on each further attempt. why: if the provider is still down, wait longer rather than hammer it. */
    backoff: true,
    /** Never wait longer than this between attempts. why: caps the wait so a receipt is never stuck for long. */
    maxDelaySeconds: 90,
  },

  /** How much runs at once. */
  concurrency: {
    /** Receipts the worker reads at the same time. why: two keeps a batch moving; more would only queue behind the free-tier pacing. */
    receipts: 2,
    /** Summaries the worker writes at the same time. why: summaries are occasional and long-running; one at a time is plenty. */
    summaries: 1,
    /** How often the worker checks the queue for new jobs. why: a new upload starts within about a second, at negligible cost to Postgres. */
    queuePollSeconds: 1,
    /** Postgres connections per process (website and worker each get their own pool). why: ample for one site and one worker; well under Postgres's default limit of 100. */
    dbPoolSize: 10,
  },

  /** Upload limits, enforced on the server and shown on the upload screen. */
  uploads: {
    /** why: phone photos and scanned PDFs are 1–5 MB; 10 MB covers large scans and fits Gemini's inline request limit. */
    maxFileMB: 10,
    /** why: about one expense claim's worth; at free-tier pacing a full batch still finishes in roughly 2 minutes. */
    maxFiles: 10,
  },

  /** Screen behaviour. */
  ui: {
    /** How often the processing and summary screens check for updates. why: feels live without flooding the server. */
    pollMs: 2_000,
    /** A retry stays invisible until work has run this long; then "There was an issue on our end…" shows. why: users only hear about a retry when it actually makes them wait. */
    delayNoticeMs: 2 * 60_000,
    /** Batches shown as cards under the upload area: the newest `count` uploaded within `withinHours`.
     *  why: what you've just uploaded is still there after a refresh, sign-out or another device, without the
     *  upload screen turning into a second batches list (everything older is under Batches). */
    recentBatches: { count: 3, withinHours: 24 },
  },

  /** How long a sign-in lasts. */
  session: {
    /** why: the minimal account system; people shouldn't have to sign in on every visit. */
    days: 30,
  },
} as const;

export type TallyConfig = typeof config;
