# Tally

Upload photos or PDFs of receipts and get a clean expense summary in naira.

Tally is one AI-powered flow, built end to end:

1. **Upload**: one or more receipts (JPG, PNG, WebP, HEIC or PDF, up to 10 MB each, 10 per batch).
2. **Processing**: each receipt is read in the background. The screen shows its real status: pending, processing, done or failed.
3. **Result**: the extracted merchant, date, category, line items and totals, with low-confidence values marked for checking.
4. **Summarise batch**: the one follow-up action. It produces totals by category, a short overview, and anything worth a second look.

There's deliberately no landing page, editing, sharing or exporting, and the account system is the minimum needed (email and password).

---

## AI providers and SDKs

Two models, each chosen for its task:

| Task | Provider · model | SDK |
|---|---|---|
| **Read the receipt** (image/PDF → text, plus one verdict: receipt, unreadable or not a receipt) | Google Gemini · `gemini-3.5-flash-lite`, backup `gemini-3.1-flash-lite` | [`@google/genai`](https://www.npmjs.com/package/@google/genai), Google's official Gen AI SDK |
| **Structure the receipt** (text → fields) and **write the batch summary** | DeepSeek · `deepseek-flash`, with a separate system prompt for each role | [`openai`](https://www.npmjs.com/package/openai), OpenAI's official SDK, pointed at DeepSeek |

### Why DeepSeek runs through the OpenAI SDK

DeepSeek doesn't publish an official JavaScript/Node SDK. Its API is designed to be OpenAI-compatible, and [DeepSeek's documentation](https://api-docs.deepseek.com/) tells you to use the official OpenAI SDK with DeepSeek's base URL. That's what Tally does ([`src/server/ai/deepseek.ts`](src/server/ai/deepseek.ts)):

```ts
new OpenAI({ apiKey: DEEPSEEK_API_KEY, baseURL: "https://api.deepseek.com" });
```

The only DeepSeek-specific request field is `thinking`. It's turned off for structuring (a direct mapping task) and on, at low effort, for the summary. The SDK passes it through as-is. Nothing else in the code is DeepSeek-specific, and there are no unofficial wrappers or hand-written HTTP clients.

### Why Gemini reads the receipt

DeepSeek's API accepts text only, so it can't read images or PDFs. Gemini reads the receipt image or PDF and copies down what's printed, and DeepSeek works from that text.

### Prompts and parameters

Each role has its own written system prompt in [`src/server/ai/prompts/`](src/server/ai/prompts/). That file also holds the role's fixed request settings, each with a one-line `why:`. The model, temperature, token cap and thinking level for each role are in [`tally.config.ts`](tally.config.ts), each with its reason.

| Role | Prompt | Job | Key settings, and why |
|---|---|---|---|
| **OCR** (Gemini) | [`ocr.ts`](src/server/ai/prompts/ocr.ts) | Transcribe exactly what's printed. Give one verdict (receipt, unreadable or not a receipt), and describe any problem in one plain sentence, saying only what it can see | `temperature 0`: faithful copy · JSON schema with 3 fields: nothing to parse out of prose · `thinking minimal`: copying text needs little reasoning, and it answers sooner · `8192` tokens: a long receipt fits with room to spare |
| **Structuring** (DeepSeek) | [`structure.ts`](src/server/ai/prompts/structure.ts) | Turn the text into the receipt schema: kobo integers, ISO dates, a fixed category list, `null` when a value isn't printed, a confidence level per field | `temperature 0`: same text, same fields · JSON mode plus a worked example, as DeepSeek recommends · `thinking off`: a direct mapping task · receipt text fenced in `"""` so it can't act as instructions |
| **Summary** (DeepSeek) | [`summary.ts`](src/server/ai/prompts/summary.ts) | Write a 2–4 sentence overview and up to 8 flags from numbers our code already calculated. Never recalculate | `thinking low`: helps spot duplicates and mismatches · temperature not sent, because DeepSeek ignores it in thinking mode · `6000` tokens: thinking counts toward the cap |

### Structured output

Each role's answer is defined once, as a zod schema in [`schemas.ts`](src/server/ai/schemas.ts). The JSON Schema each model is **asked** for is generated from it, and every answer is **checked** against it in our own code. So the two can't drift apart.

| Role | Asked with | Checked | Retry when the check fails | If it still fails |
|---|---|---|---|---|
| **OCR** (Gemini) | `responseJsonSchema`: Gemini enforces the schema while it writes | zod `OcrResultSchema` | Moves to the backup model, once | Receipt fails: "Something went wrong on our end" |
| **Structuring** (DeepSeek) | JSON mode, plus the schema and a worked example in the prompt | zod `ExtractionSchema` | DeepSeek is shown its answer and the exact problems, and asked to correct them, once | Receipt fails: "Something went wrong on our end" |
| **Summary** (DeepSeek) | JSON mode, plus the schema and a worked example in the prompt | zod `SummaryAnalysisSchema`. Flags may only name receipts in the batch | Same corrected try, once | Summary fails, and can be tried again from the batch |

- DeepSeek's JSON mode guarantees valid JSON, not a particular shape. Its schema-enforcing "strict" mode is a beta on a separate URL, and it drops rules we rely on (such as minimum lengths), so Tally relies on its own check instead.
- The number of corrected tries is `retries.invalidOutputRepairs` in [`tally.config.ts`](tally.config.ts). It happens inside the same attempt and takes seconds, so the user only ever sees "Processing".
- An answer cut off at its token cap is never retried. The same cap would cut it off again, so the log names the setting to raise instead.
- An answer is never patched or guessed at. A corrected try is a new answer from the model that has to pass the same check.
- Every corrected try is recorded on the attempt in `receipt_attempts`.

---

## How it works

```
Browser ──upload──▶ Next.js API ──(one transaction)──▶ Postgres: batch + receipts + queued jobs
   ▲                     │ replies immediately
   │ polls every 2s      ▼
   └──── status ◀── Postgres ◀── Worker (separate process, pg-boss)
                                   ├─ Gemini: OCR + readability check
                                   └─ DeepSeek: structure into the receipt schema
```

- **Uploads never wait for AI.** The upload request validates the files (type is checked from the actual file contents, not just the name), stores them, and records the batch, its receipts and their jobs in a single transaction. Then it replies. The worker does the AI work.
- **Structured output only.** Gemini is given a JSON schema, and DeepSeek runs in JSON mode. Every answer is validated with [zod](https://zod.dev) ([`src/server/ai/schemas.ts`](src/server/ai/schemas.ts)): amounts are whole kobo, dates are ISO, categories come from a fixed list, and every field carries a confidence level. An answer that doesn't fit gets one corrected try, and is then recorded as a failure. It's never patched or guessed at (see "Structured output" above).
- **The AI never does the maths.** Totals, category splits and averages are calculated by our own code. The summary model only writes the overview and the flags, from those numbers.
- **Built to succeed on the first try.** Images are shrunk to at most 2,000 px before OCR ([`prepare-image.ts`](src/server/ai/prepare-image.ts)), because every call uploads the whole image and upload time dominates on a slow connection. Within a single attempt, a busy provider is absorbed automatically: the main OCR model gets 20 s, then the backup (an older Gemini model) gets one call of up to 30 s, and DeepSeek gets a second call. A receipt gets one job attempt: if all of that fails, it fails "on our end" and the user can press **Try again** (`POST /api/batches/:id/retry`, counted against the upload rate limit). Summaries get 3 attempts, with back-off.
- **Failures are recorded and truthful.** Every attempt is logged in `receipt_attempts`, with outcome, stage, duration and the model that answered. Users see plain language:
  - a blurry photo or a file that isn't a receipt gets the specific reason, because the user can fix it
  - a problem on our side gets "Something went wrong on our end… It isn't a problem with your file."
  - a retry is invisible unless processing runs past 2 minutes, and then the user is told: "There was an issue on our end. Please hold on a few minutes while we sort it out."
  - model names and attempt counts are never shown.

### Rate limits

Both endpoints that start AI work are limited per signed-in user, over a sliding window:

| Endpoint | Limit (in `tally.config.ts` → `rateLimits`) | Counted in |
|---|---|---|
| Upload (`POST /api/batches`) | 30 per 10 minutes | Receipts: a 10-file upload uses 10 |
| Summarise (`POST /api/batches/:id/summary`) | 10 per 10 minutes | Runs actually queued |

- **Refused before any work.** An upload over the limit gets `429 Too Many Requests` with a `Retry-After` header. No file is stored and nothing is queued.
- **Only real work counts.** Each request is recorded in `rate_limit_hits`, in the same transaction that queues its jobs, under a lock per user. Two requests at the same instant can't both slip through. A request that's refused, or fails to save, doesn't count. Neither does clicking "Summarise" while a summary is already running.
- **Plain language on screen.** For example: "You've uploaded a lot of receipts in a short time. You can upload 1 more now, or all 3 in 6 minutes."
- This sits on top of the worker's concurrency cap. The cap protects the AI providers; these limits protect us from too much work being asked for.

### Job records

Every unit of work has a row in Postgres that always shows its true state. The queue (pg-boss) decides when work runs, but these rows are the record:

| Unit of work | Job record | One row per attempt |
|---|---|---|
| Reading one receipt | `receipts` ("Try again" starts a new `run`) | `receipt_attempts`, numbered by run |
| Summarising one batch | `summaries` (re-running "Summarise" starts a new `run`) | `summary_attempts`, numbered by run |

| Column | Holds | Who it's for |
|---|---|---|
| `status` | `pending` → `processing` → `done` / `failed` | The UI shows this |
| `attempt`, `max_attempts` | Current attempt and the limit | Us only. Never shown |
| `failure_code` | `unreadable`, `not_a_receipt`, `invalid_output` or `model_unavailable` | Us, and the UI (to pick the right copy) |
| `failure_message` | The plain-language message the user sees | Users |
| `error_detail` | The real technical error, e.g. `Gemini: This operation was aborted` | Us only. Never sent to the browser |

- Each attempt row records its outcome, stage, note, real error, duration and the model that answered.
- A job the queue gives up on without a result (say, the worker crashed) is still failed honestly, with an `error_detail` saying so.
- Every job column is described inside the database. Run `\d+ receipts` in `psql` to see the descriptions; pgAdmin and DBeaver show them too. Prisma Studio doesn't show database comments.

### File storage

Uploaded files never go into the database. Postgres stores only each file's **storage key**, plus its name, type and size for display. The files themselves live in storage:

| | Local development (this repo) | Production |
|---|---|---|
| Where files live | A folder on disk: `STORAGE_DIR` in `.env.local` (default `./storage`, git-ignored) | Object storage, e.g. Cloudflare R2 or AWS S3 |
| What Postgres holds | `receipts.storage_key`, e.g. `aa2c3150-…/01-ed947e18-….jfif` | The same key, unchanged |

- **The key** is `{batchId}/{position}-{random id}.{ext}`. It's generated on the server and never taken from the user. Any key that would point outside the storage folder is refused.
- **Jobs carry only IDs.** A queued job holds the receipt ID (about 60 bytes), never the file. The worker looks up the key and reads the file from storage.
- **One small module.** All file access goes through [`src/server/storage.ts`](src/server/storage.ts), which has three functions: `putFile`, `getFile` and `deleteFile`. Only three places call them:
  - the upload route
  - the worker
  - the route that shows a receipt's original file
- **Deleting leaves nothing behind.** When a file is deleted, its batch folder is removed once it's empty, the same as object storage, which has no folders.

**Moving to object storage:**
1. Rewrite those three functions with the official AWS SDK (`@aws-sdk/client-s3`). R2 accepts the same S3 API.
2. Add the bucket name and credentials to `.env.local` by hand.

Keys stay the same, so the database and the rest of the code don't change.

### Stack

Next.js 15 (App Router) · React 19 · Tailwind CSS v4 · TypeScript · PostgreSQL 16 (`pg`) · [pg-boss](https://github.com/timgit/pg-boss) job queue · zod · local disk storage.

Authentication is built in the repo:
- Passwords are hashed with scrypt.
- The session token sits in an httpOnly cookie, and only its HMAC is stored in the database.
- Every data route checks that the batch or receipt belongs to the signed-in user.

---

## Running it locally

**You need:** Node.js 20+, PostgreSQL 16, a [Gemini API key](https://aistudio.google.com/apikey) (the free tier works) and a [DeepSeek API key](https://platform.deepseek.com/).

```bash
git clone https://github.com/tagoeolamide-afk/ai-integration-slice.git
cd ai-integration-slice
npm install
cp .env.example .env.local   # then fill in the values. Never commit .env.local
npm run db:setup             # creates the "tally" database and its tables
```

Fill `.env.local` **by hand**. Keys are never written by tools or agents. Every secret line in [`.env.example`](.env.example) is marked `SECRET` and says where to get its value.

Run these in **two terminals**:

```bash
npm run dev      # the website: http://localhost:3000
npm run worker   # the background worker that reads receipts
```

Run **exactly one** worker. A second one exits with a message, because free-tier rate pacing lives in the worker process.

### Useful scripts

| Script | What it does |
|---|---|
| `npm run db:migrate` | Applies new files in `db/migrations/` (each runs once) |
| `npm run db:studio` | Opens Prisma Studio to browse the data. This is for viewing only: the schema is owned by `db/migrations`, so don't run `prisma migrate` or `prisma db push` |
| `npm run db:pull` | Refreshes `prisma/schema.prisma` after a migration |

### Configuration

Every changeable value lives in one file, [`tally.config.ts`](tally.config.ts). Each value has a one-line comment:

| Group | What's in it |
|---|---|
| `models` | Model for each job: OCR, OCR fallback, structuring, summary |
| `generation` | Temperature, output token cap and thinking level, per job |
| `timeouts` | Per-call timeouts, in-attempt time budgets and pauses, job expiry |
| `rateLimits` | Gemini requests per minute |
| `retries` | Attempts, delay, back-off |
| `concurrency` | Receipts and summaries processed at once, queue polling, DB pool size |
| `uploads` | Max file size and files per batch, shown on screen and enforced on the server |
| `ui` | Status polling interval, and when the "issue on our end" notice appears |
| `session` | How long a sign-in lasts |

It's checked at startup. A bad value, or a job expiry too short for one attempt's time limits, stops the app with a message naming the exact setting. Restart `npm run dev` and `npm run worker` after changing it. `.env.local` holds only secrets and machine-specific settings.

**Free tier:** `rateLimits.geminiRequestsPerMinute: 5` spaces Gemini calls so a full batch queues instead of hitting rate limits. With billing enabled, raise it and batches will process faster.

---

## Project layout

```
app/
├─ tally.config.ts        every changeable value (models, timeouts, limits…)
├─ db/migrations/         SQL schema (source of truth)
├─ src/app/               screens + API routes (upload, batch status, summary, original file)
├─ src/server/ai/         Gemini + DeepSeek clients, schemas, error types, in-attempt recovery
├─ src/server/pipeline/   one attempt at a receipt / a summary
├─ src/server/views.ts    what each screen is allowed to see (decides status wording server-side)
├─ src/server/storage.ts  file storage: local disk now, object storage later (see "File storage")
├─ src/worker/            the background worker
└─ src/lib/               shared types and user-facing copy
```

## Not production

This is a public showcase, not a deployed service. Before production, you'd move file storage from local disk to object storage (e.g. Cloudflare R2 or S3; see "File storage") and run the worker as its own managed process.
