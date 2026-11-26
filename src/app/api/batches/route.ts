import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/server/auth/session";
import { transaction } from "@/server/db";
import { enqueueInTransaction, QUEUES, type ExtractReceiptJob } from "@/server/queue";
import { check, RateLimited, take } from "@/server/rate-limit";
import { MIME_FOR, sniff } from "@/server/sniff";
import { deleteFile, putFile } from "@/server/storage";
import { ACCEPTED_LABEL, MAX_FILE_BYTES, MAX_FILE_MB, MAX_FILES, detectType, extensionOf, formatBytes } from "@/lib/upload-rules";

export const runtime = "nodejs";

export type RejectedFile = { index: number; name: string; reason: string };
export type UploadErrorBody = {
  error: { code: string; message: string; rejected?: RejectedFile[] };
};
export type UploadOkBody = { batchId: string; receipts: { id: string; fileName: string }[] };

const fail = (status: number, code: string, message: string, rejected?: RejectedFile[]) =>
  NextResponse.json<UploadErrorBody>({ error: { code, message, ...(rejected ? { rejected } : {}) } }, { status });

/** 429 with the exact wait in Retry-After. Nothing was stored or queued, and the request didn't count. */
const limited = (r: RateLimited) =>
  NextResponse.json<UploadErrorBody>(
    { error: { code: "rate_limited", message: r.userMessage } },
    { status: 429, headers: { "Retry-After": String(r.retryAfterSeconds) } },
  );

/**
 * POST /api/batches  (multipart/form-data, field "files")
 * Validates every file on the server, stores them, then creates the batch, its receipts
 * and one queued job per receipt in a single transaction. Returns immediately; the
 * worker does the AI processing in the background.
 * Rate limited per user (rateLimits.uploads, counted in receipts): refused with 429 before
 * anything is stored, and recorded in the same transaction that queues the work.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Your session has ended. Sign in again to upload.");

  // Out of uploads entirely? Refuse before reading the body.
  const exhausted = await check(user.id, "upload", 1);
  if (exhausted) return limited(exhausted);

  // Cheap guard before buffering the body
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_FILES * MAX_FILE_BYTES + 1024 * 1024)
    return fail(413, "too_large", `This upload is too large. Send up to ${MAX_FILES} files of ${MAX_FILE_MB} MB each.`);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, "bad_request", "The upload couldn’t be read. Please try again.");
  }

  const files = form.getAll("files").filter((v): v is File => v instanceof File);
  if (files.length === 0) return fail(400, "no_files", "No files were received. Add at least one receipt.");
  if (files.length > MAX_FILES)
    return fail(400, "too_many_files", `A batch can hold up to ${MAX_FILES} receipts. You sent ${files.length}.`);

  // ---- Validate every file: size, declared type, and actual contents ----
  const rejected: RejectedFile[] = [];
  const accepted: { name: string; data: Buffer; mime: string; ext: string }[] = [];

  for (const [index, file] of files.entries()) {
    const name = file.name || `file-${index + 1}`;
    const ext = extensionOf(name);
    const claimed = detectType(name, file.type);
    if (!claimed) {
      rejected.push({
        index,
        name,
        reason: `${ext ? `.${ext} files aren’t` : "This file type isn’t"} supported. Use ${ACCEPTED_LABEL}.`,
      });
      continue;
    }
    if (file.size === 0) {
      rejected.push({ index, name, reason: "This file is empty." });
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      rejected.push({ index, name, reason: `${formatBytes(file.size)} is over the ${MAX_FILE_MB} MB limit.` });
      continue;
    }
    const data = Buffer.from(await file.arrayBuffer());
    const actual = sniff(data);
    if (actual !== claimed.label) {
      rejected.push({
        index,
        name,
        reason: `File contents don’t match .${ext || claimed.label.toLowerCase()}. It may be renamed or damaged.`,
      });
      continue;
    }
    accepted.push({ name, data, mime: MIME_FOR[actual], ext: ext || claimed.label.toLowerCase() });
  }

  if (rejected.length > 0) {
    const first = rejected[0];
    const message =
      rejected.length === 1
        ? `${first.name} isn’t a valid receipt file, so nothing was uploaded.`
        : `${rejected.length} files aren’t valid receipt files, so nothing was uploaded.`;
    return fail(422, "files_rejected", message, rejected);
  }

  // ---- Rate limit, counted in receipts, before anything is stored ----
  const over = await check(user.id, "upload", accepted.length);
  if (over) return limited(over);

  // ---- Store files, then commit rate-limit hit + batch + receipts + jobs atomically ----
  const batchId = randomUUID();
  const stored = accepted.map((f, i) => ({
    ...f,
    id: randomUUID(),
    position: i + 1,
    key: `${batchId}/${String(i + 1).padStart(2, "0")}-${randomUUID()}.${f.ext}`,
  }));

  try {
    await Promise.all(stored.map((f) => putFile(f.key, f.data)));
    await transaction(async (client) => {
      await take(client, user.id, "upload", stored.length); // authoritative: throws if another request just used the room
      await client.query("INSERT INTO batches (id, user_id) VALUES ($1, $2)", [batchId, user.id]);
      for (const f of stored) {
        await client.query(
          `INSERT INTO receipts (id, batch_id, position, file_name, mime_type, size_bytes, storage_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [f.id, batchId, f.position, f.name, f.mime, f.data.length, f.key],
        );
      }
      await enqueueInTransaction<ExtractReceiptJob>(
        client,
        QUEUES.extractReceipt,
        stored.map((f) => ({ receiptId: f.id })),
      );
    });
  } catch (err) {
    await Promise.allSettled(stored.map((f) => deleteFile(f.key)));
    if (err instanceof RateLimited) return limited(err);
    console.error("[upload] failed to save batch:", err);
    return fail(
      500,
      "server_error",
      "We couldn’t save this upload on our side. Nothing was saved and no receipts are being processed.",
    );
  }

  return NextResponse.json<UploadOkBody>(
    { batchId, receipts: stored.map((f) => ({ id: f.id, fileName: f.name })) },
    { status: 201 },
  );
}
