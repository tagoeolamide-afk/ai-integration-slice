"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AnimatedHeight } from "@/components/ui/animated-height";
import { UploadFrame } from "./upload-frame";
import Link from "next/link";
import { config } from "@config";
import type { BatchView } from "@/lib/batch-types";
import { BatchCard, placeholderView } from "./batch-card";
import {
  AlertIcon,
  CheckCircleIcon,
  FileXIcon,
  ImageIcon,
  PdfIcon,
  PlusIcon,
  UploadIcon,
  XIcon,
} from "@/components/ui/icons";
import { ACCEPT_ATTR, ACCEPTED_LABEL, MAX_FILE_MB, MAX_FILES, checkFile, fileKey, formatBytes } from "@/lib/upload-rules";

type Entry = {
  id: string;
  name: string;
  size: number;
  status: "ready" | "rejected";
  label?: string;
  kind?: "image" | "pdf";
  reason?: string;
  previewUrl?: string;
  file?: File;
};

type Phase = "idle" | "uploading" | "complete" | "failed";
type Failure =
  | { kind: "network"; atPercent: number } // connection dropped mid-upload
  | { kind: "server"; message: string } // server rejected one or more files (rows marked)
  | { kind: "limit"; message: string } // rate limit reached (429): nothing was stored
  | { kind: "error"; message: string }; // server couldn't save (5xx etc.)

type UploadResponse =
  | { batchId: string }
  | { error: { code: string; message: string; rejected?: { index: number; name: string; reason: string }[] } };

let seq = 0;
const nextId = () => `f${++seq}`;
const PREVIEWABLE = new Set(["JPG", "PNG", "WebP"]);

const RECENT = config.ui.recentBatches.count;

export function UploadForm({ recent }: { recent: BatchView[] }) {
  const router = useRouter();

  const [entries, setEntries] = useState<Entry[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  /** Recent batches, newest first: the server's list when the page loads, plus anything uploaded since.
   *  Each shows a live card under the upload area; only the newest few are kept (ui.recentBatches). */
  const [batches, setBatches] = useState<BatchView[]>(recent);
  /** Accordion: one card open at a time. The newest starts open, and a new upload opens its own card. */
  const [openId, setOpenId] = useState<string | null>(recent[0]?.id ?? null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [dragging, setDragging] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [clearing, setClearing] = useState(false);
  const reduceMotion = useReducedMotion();

  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const dragDepth = useRef(0);

  const ready = entries.filter((e) => e.status === "ready");
  const rejected = entries.filter((e) => e.status === "rejected");
  const readyBytes = ready.reduce((s, e) => s + e.size, 0);
  const locked = phase === "uploading" || phase === "complete";
  const full = ready.length >= MAX_FILES;

  // Free object URLs for thumbnails on unmount
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  useEffect(() => () => entriesRef.current.forEach((e) => e.previewUrl && URL.revokeObjectURL(e.previewUrl)), []);

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      xhrRef.current?.abort();
    },
    [],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      if (locked || files.length === 0) return;
      if (failure?.kind === "network") {
        setFailure(null);
        setPhase("idle");
      }

      const prev = entriesRef.current;
      const accepted = prev.filter((e) => e.status === "ready");
      const keys = new Set(accepted.map(fileKey));
      let count = accepted.length;
      let added = 0;
      let refused = 0;

      const incoming: Entry[] = files.map((file) => {
        const v = checkFile(file, count, keys);
        if (!v.ok) {
          refused++;
          return { id: nextId(), name: file.name, size: file.size, status: "rejected", reason: v.reason };
        }
        count++;
        added++;
        keys.add(fileKey(file));
        return {
          id: nextId(),
          name: file.name,
          size: file.size,
          status: "ready",
          label: v.label,
          kind: v.kind,
          file,
          previewUrl: PREVIEWABLE.has(v.label) ? URL.createObjectURL(file) : undefined,
        };
      });

      setEntries([...prev, ...incoming]);
      setAnnouncement(
        [added && `${added} ${added === 1 ? "file" : "files"} added`, refused && `${refused} can’t be uploaded`]
          .filter(Boolean)
          .join(", ") + ".",
      );
    },
    [locked, failure],
  );

  function remove(id: string) {
    const target = entries.find((e) => e.id === id);
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    setEntries(entries.filter((e) => e.id !== id));
  }

  // Fade every row out together, then swap to the empty drop area (its height eases)
  function clearAll() {
    if (clearing) return;
    setClearing(true);
    setTimeout(
      () => {
        entriesRef.current.forEach((e) => e.previewUrl && URL.revokeObjectURL(e.previewUrl));
        setEntries([]);
        setFailure(null);
        setPhase("idle");
        setClearing(false);
      },
      reduceMotion ? 0 : 180,
    );
  }

  function clearRejected() {
    setEntries((prev) => prev.filter((e) => e.status === "ready"));
    if (failure?.kind === "server") {
      setFailure(null);
      setPhase("idle");
    }
  }

  // One multipart request; real upload progress drives the bar. The server validates every file,
  // stores them, and creates the batch + receipts + queued jobs in one transaction.
  function startUpload() {
    const sending = ready.filter((e) => e.file);
    if (sending.length === 0) return;
    setFailure(null);
    setPhase("uploading");
    setProgress(0);

    const form = new FormData();
    sending.forEach((e) => form.append("files", e.file!, e.name));

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    let sentFraction = 0;

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      sentFraction = ev.loaded / ev.total;
      setProgress(Math.min(0.99, sentFraction)); // 100% only once the server confirms it saved
    };

    xhr.onload = () => {
      xhrRef.current = null;
      let body: UploadResponse | null = null;
      try {
        body = JSON.parse(xhr.responseText) as UploadResponse;
      } catch {
        body = null;
      }

      if (xhr.status === 201 && body && "batchId" in body) {
        // The receipts are already queued and being read. Show the batch's card straight away,
        // let the "uploaded" state register for a moment, then free the upload area for more.
        const batch = { id: body.batchId, files: sending.map((e) => ({ name: e.name, kind: e.kind ?? "image" })) };
        setBatches((prev) => [placeholderView(batch), ...prev].slice(0, RECENT));
        setOpenId(batch.id);
        setProgress(1);
        setPhase("complete");
        setAnnouncement(`${sending.length === 1 ? "Receipt" : `${sending.length} receipts`} uploaded. Processing has started.`);
        resetTimer.current = setTimeout(clearAll, reduceMotion ? 300 : 900);
        return;
      }

      setPhase("failed");
      setProgress(0); // nothing was saved, so the frame returns to dashed
      if (xhr.status === 401) {
        router.replace("/sign-in");
        return;
      }
      const error = body && "error" in body ? body.error : null;
      if (xhr.status === 429 && error) {
        setFailure({ kind: "limit", message: error.message });
        return;
      }
      if (xhr.status === 422 && error?.rejected?.length) {
        const reasonFor = new Map(error.rejected.map((r) => [sending[r.index]?.id, r.reason]));
        setEntries((prev) =>
          prev.map((e) => (reasonFor.has(e.id) ? { ...e, status: "rejected", reason: reasonFor.get(e.id) } : e)),
        );
        setFailure({ kind: "server", message: error.message });
        return;
      }
      setFailure({
        kind: "error",
        message: error?.message ?? `The server responded with an error (${xhr.status}). Nothing was saved.`,
      });
    };

    xhr.onerror = () => {
      xhrRef.current = null;
      setPhase("failed");
      setProgress(0);
      setFailure({ kind: "network", atPercent: Math.round(sentFraction * 100) });
    };

    xhr.open("POST", "/api/batches");
    xhr.send(form);
  }

  // ---------- Drag and drop ----------
  function onDragEnter(e: DragEvent) {
    e.preventDefault();
    if (locked || full) return;
    dragDepth.current++;
    setDragging(true);
  }
  function onDragLeave(e: DragEvent) {
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }
  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (locked || full) return;
    addFiles(Array.from(e.dataTransfer.files));
  }

  // Stop the browser from opening a file dropped outside the zone
  useEffect(() => {
    const stop = (e: globalThis.DragEvent) => e.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);

  const hasEntries = entries.length > 0;
  const active = dragging || hasEntries;

  // Map overall byte progress onto files (sent in order): one border segment per file.
  const cumulative = ready.reduce<number[]>((acc, e) => [...acc, (acc.at(-1) ?? 0) + e.size], []);
  const sentBytes = progress * readyBytes;
  const sentCount = phase === "complete" ? ready.length : cumulative.filter((c) => c <= sentBytes + 1).length;
  const uploadingNow = phase === "uploading" || phase === "complete";
  const solid =
    phase === "complete" ? 1 : phase !== "uploading" ? 0 : ready.length === 1 ? progress : sentCount / ready.length;
  const sendStates = new Map<string, SendState>(
    uploadingNow
      ? ready.map((e, i): [string, SendState] => [
          e.id,
          i < sentCount ? "sent" : i === sentCount ? "sending" : "waiting",
        ])
      : [],
  );
  const openPicker = () => inputRef.current?.click();

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      {failure && <FailureBanner failure={failure} />}

      <UploadFrame
        tone={active ? "active" : "idle"}
        solid={solid}
        marching={phase === "uploading"}
        onDragEnter={onDragEnter}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className="p-3 sm:px-7 sm:py-5"
      >
        <div className={`rounded-[20px] transition-colors duration-200 ${active ? "bg-primary-10" : "bg-paper"}`}>
          <AnimatedHeight viewKey={hasEntries ? "list" : "empty"}>
            {!hasEntries ? (
              <div key="empty" className="animate-fade-in flex flex-col items-center px-6 py-14 text-center sm:py-16">
                <span
                  className={`grid size-12 place-items-center rounded-full transition-colors ${
                    dragging ? "bg-primary-60 text-white" : "bg-surface text-primary-60 ring-1 ring-primary-20"
                  }`}
                >
                  <UploadIcon className="size-[22px]" />
                </span>
                <p className="mt-4 text-[15px] font-medium text-ink">
                  {dragging ? "Release to add your receipts" : "Drag receipts here"}
                </p>
                <p className="mt-1 text-sm text-ink-2">
                  or{" "}
                  <button
                    type="button"
                    onClick={openPicker}
                    className="font-medium text-primary-60 underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
                  >
                    choose files
                  </button>{" "}
                  from your device
                </p>
                <p className="mt-5 text-[13px] text-ink-3">
                  {ACCEPTED_LABEL} · up to {MAX_FILE_MB} MB each · up to {MAX_FILES} receipts per batch
                </p>
              </div>
            ) : (
              <div
                key="list"
                className={`animate-fade-in p-2 transition-opacity duration-150 ease-out sm:p-3 ${clearing ? "opacity-0" : ""}`}
              >
                <ul className="max-h-[420px] overflow-y-auto">
                  <AnimatePresence initial={false}>
                    {entries.map((e) => (
                      <FileRow
                        key={e.id}
                        entry={e}
                        locked={locked || clearing}
                        reduceMotion={!!reduceMotion}
                        sendState={sendStates.get(e.id)}
                        onRemove={() => remove(e.id)}
                      />
                    ))}
                  </AnimatePresence>
                </ul>
                <div className="flex items-center justify-between gap-3 px-2 py-1.5">
                  <button
                    type="button"
                    onClick={openPicker}
                    disabled={locked || full}
                    className="inline-flex items-center gap-2 rounded-lg text-sm font-medium text-primary-60 hover:text-primary-70
                    disabled:cursor-not-allowed disabled:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-60"
                  >
                    <PlusIcon />
                    {full ? "Batch is full" : dragging ? "Release to add" : "Add more receipts"}
                  </button>
                  <span className="tabular text-[13px] text-ink-3">
                    {ready.length} of {MAX_FILES} added
                  </span>
                </div>
              </div>
            )}
          </AnimatedHeight>
        </div>
      </UploadFrame>

      {hasEntries ? (
        <div className={`mt-4 transition-opacity duration-150 ease-out ${clearing ? "opacity-0" : ""}`}>
          <Footer
            phase={phase}
            progress={progress}
            readyCount={ready.length}
            rejectedCount={rejected.length}
            readyBytes={readyBytes}
            onUpload={startUpload}
            onClearAll={clearAll}
            onClearRejected={clearRejected}
            retry={failure?.kind === "network" || failure?.kind === "error" || failure?.kind === "limit"}
          />
        </div>
      ) : (
        <p className="mt-4 text-center text-[13px] text-ink-3">
          Each receipt is read in the background. You can leave this page once the upload finishes.
        </p>
      )}

      {batches.length > 0 && (
        <section aria-labelledby="recent-heading" className="mt-10">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 id="recent-heading" className="text-[13px] font-semibold text-ink-2">
              Recent uploads
            </h2>
            <Link
              href="/batches"
              className="rounded text-[13px] font-medium text-primary-60 hover:underline focus-visible:outline-2 focus-visible:outline-primary-60"
            >
              See all batches
            </Link>
          </div>
          <div className="flex flex-col gap-4">
            <AnimatePresence initial={false} mode="popLayout">
              {batches.map((b) => (
                <motion.div
                  key={b.id}
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.32, ease: EASE_OUT }}
                >
                  <BatchCard
                    initial={b}
                    open={openId === b.id}
                    onToggle={() => setOpenId((id) => (id === b.id ? null : b.id))}
                  />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </section>
      )}
    </div>
  );
}

type SendState = "waiting" | "sending" | "sent";

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/**
 * Enter: height opens, then the card fades/settles in.
 * Exit: the card fades and shrinks slightly while its height collapses,
 * so the rows below glide up and the frame shrinks with them.
 */
function FileRow({
  entry,
  locked,
  reduceMotion,
  sendState,
  onRemove,
}: {
  entry: Entry;
  locked: boolean;
  reduceMotion: boolean;
  sendState?: SendState;
  onRemove: () => void;
}) {
  const rejected = entry.status === "rejected";
  const instant = { duration: 0 };
  return (
    <motion.li
      initial={{ height: 0, opacity: 0 }}
      animate={{
        height: "auto",
        opacity: 1,
        transition: reduceMotion
          ? instant
          : { height: { duration: 0.26, ease: EASE_OUT }, opacity: { duration: 0.2, delay: 0.06 } },
      }}
      exit={{
        height: 0,
        opacity: 0,
        transition: reduceMotion
          ? instant
          : { height: { duration: 0.24, ease: EASE_OUT, delay: 0.04 }, opacity: { duration: 0.16 } },
      }}
      className="overflow-hidden"
    >
      <div className="pb-2">
        <motion.div
          initial={{ scale: 0.98 }}
          animate={{ scale: 1, transition: reduceMotion ? instant : { duration: 0.26, ease: EASE_OUT } }}
          exit={{ scale: 0.97, transition: reduceMotion ? instant : { duration: 0.16, ease: EASE_OUT } }}
          className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-opacity ${
            rejected ? "border-danger/15 bg-danger-soft" : "border-primary-20/70 bg-surface"
          } ${locked && rejected ? "opacity-50" : ""}`}
        >
          <Thumb entry={entry} />
          <div className="min-w-0 flex-1">
            <p className={`truncate text-sm font-medium ${rejected ? "text-ink-2" : "text-ink"}`} title={entry.name}>
              {entry.name}
            </p>
            {rejected ? (
              <p className="mt-0.5 flex items-start gap-1 text-[13px] text-danger">
                <AlertIcon className="mt-[2px] size-3.5 shrink-0" />
                <span>{entry.reason}</span>
              </p>
            ) : (
              <p className="tabular mt-0.5 text-[13px] text-ink-3">
                {entry.label} · {formatBytes(entry.size)}
              </p>
            )}
          </div>
          {sendState ? (
            <SendBadge state={sendState} />
          ) : (
            <button
              type="button"
              onClick={onRemove}
              disabled={locked}
              aria-label={`Remove ${entry.name}`}
              title="Remove"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-ink/[0.05] hover:text-ink
            disabled:pointer-events-none disabled:opacity-0 focus-visible:outline-2 focus-visible:outline-primary-60"
            >
              <XIcon />
            </button>
          )}
        </motion.div>
      </div>
    </motion.li>
  );
}

function SendBadge({ state }: { state: SendState }) {
  if (state === "sent")
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-primary-60">
        <CheckCircleIcon /> Sent
      </span>
    );
  if (state === "sending")
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-ink-2">
        <Spinner className="size-3.5 text-primary-60" /> Sending
      </span>
    );
  return <span className="shrink-0 text-[13px] text-ink-3">Waiting</span>;
}

function Thumb({ entry }: { entry: Entry }) {
  const [broken, setBroken] = useState(false);
  const box = "grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border";
  if (entry.status === "rejected")
    return (
      <span className={`${box} border-danger/15 bg-surface text-danger`}>
        <FileXIcon />
      </span>
    );
  if (entry.previewUrl && !broken)
    return (
      <span className={`${box} border-line bg-surface-2`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
        <img src={entry.previewUrl} alt="" className="size-full object-cover" onError={() => setBroken(true)} />
      </span>
    );
  return (
    <span className={`${box} border-line bg-primary-10 text-primary-60`}>
      {entry.kind === "pdf" ? <PdfIcon /> : <ImageIcon />}
    </span>
  );
}

function Footer({
  phase,
  progress,
  readyCount,
  rejectedCount,
  readyBytes,
  onUpload,
  onClearAll,
  onClearRejected,
  retry,
}: {
  retry: boolean;
  phase: Phase;
  progress: number;
  readyCount: number;
  rejectedCount: number;
  readyBytes: number;
  onUpload: () => void;
  onClearAll: () => void;
  onClearRejected: () => void;
}) {
  const busy = phase === "uploading" || phase === "complete";
  const pct = Math.round(progress * 100);
  const noun = (n: number) => `${n} ${n === 1 ? "receipt" : "receipts"}`;

  return (
    <div className="border-t border-line bg-surface-2 px-4 py-3.5">
      {busy ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 sm:max-w-[320px]">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-ink">
                {phase === "complete" ? (
                  <span className="inline-flex items-center gap-1.5 text-success">
                    <CheckCircleIcon /> {noun(readyCount)} uploaded
                  </span>
                ) : (
                  `Uploading ${noun(readyCount)}`
                )}
              </span>
              <span className="tabular text-ink-3">
                {formatBytes(readyBytes * progress)} of {formatBytes(readyBytes)}
              </span>
            </div>
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-primary-10"
              role="progressbar"
              aria-label="Upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
            >
              <div
                className={`h-full rounded-full transition-[width] duration-200 ease-out ${phase === "complete" ? "bg-success" : "bg-primary-60"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
          {phase === "uploading" && (
            <Button disabled className="sm:min-w-[200px]">
              Uploading…
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="tabular text-[13px] text-ink-2">
            <span className="font-medium text-ink">{noun(readyCount)}</span> ready
            {rejectedCount > 0 && (
              <>
                {" · "}
                <span className="text-danger">{rejectedCount} won’t be uploaded</span>
                {" · "}
                <button
                  type="button"
                  onClick={onClearRejected}
                  className="font-medium text-ink-2 underline underline-offset-2 hover:text-ink"
                >
                  Clear them
                </button>
              </>
            )}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClearAll}>
              Clear all
            </Button>
            <Button onClick={onUpload} disabled={readyCount === 0} className="flex-1 sm:flex-none">
              {retry ? "Try again" : `Upload ${noun(readyCount)}`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function FailureBanner({ failure }: { failure: Failure }) {
  return (
    <div
      role="alert"
      className="mb-4 flex gap-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3.5 text-danger"
    >
      <AlertIcon className="mt-0.5 size-[18px] shrink-0" />
      <div className="text-[13px] leading-5">
        {failure.kind === "network" ? (
          <>
            <p className="font-semibold">The upload didn’t finish.</p>
            <p className="mt-0.5 text-danger/90">
              The connection dropped at {failure.atPercent}%. Nothing was saved and no receipts are being processed.
              Your files are still here, so you can try again.
            </p>
          </>
        ) : failure.kind === "limit" ? (
          <>
            <p className="font-semibold">Upload limit reached for now.</p>
            <p className="mt-0.5 text-danger/90">
              {failure.message} Nothing was saved. Your files are still here, so you can upload them then.
            </p>
          </>
        ) : failure.kind === "server" ? (
          <>
            <p className="font-semibold">We couldn’t accept this upload.</p>
            <p className="mt-0.5 text-danger/90">
              {failure.message} We’ve marked the files below. Remove them, then upload the rest.
            </p>
          </>
        ) : (
          <>
            <p className="font-semibold">The upload didn’t go through.</p>
            <p className="mt-0.5 text-danger/90">{failure.message} Your files are still here, so you can try again.</p>
          </>
        )}
      </div>
    </div>
  );
}
