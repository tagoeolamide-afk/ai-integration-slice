"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { StatusBadge } from "@/components/ui/status-badge";
import { ImageIcon, PdfIcon } from "@/components/ui/icons";
import { formatNaira } from "@/lib/money";
import { canTryAgain, type BatchView, type Receipt } from "@/lib/batch-types";
import { DELAY_NOTICE } from "@/lib/status-copy";
import { useBatchPoll } from "@/lib/use-batch-poll";
import { tryAgain } from "@/lib/try-again";

export type UploadedBatch = { id: string; files: { name: string; kind: "image" | "pdf" }[] };

const noun = (n: number) => `${n} ${n === 1 ? "receipt" : "receipts"}`;

/** What a just-uploaded batch's card shows before the first status check answers: its files, all still to do. */
export function placeholderView(batch: UploadedBatch): BatchView {
  return {
    id: batch.id,
    uploadedAt: "",
    finishedAt: null,
    receipts: batch.files.map((f, i) => ({
      id: `local-${i}`,
      fileName: f.name,
      kind: f.kind,
      status: "pending",
      delayed: false,
    })),
    summaryStatus: "none",
    totals: null,
    serverNow: Date.now(),
  };
}

/**
 * Appears under the upload area as soon as a batch is stored (its jobs are already queued), and for
 * the user's recent batches when the page loads (getRecentBatchViews), so it survives a refresh.
 * While receipts are read, each row is a skeleton of the result it's waiting for; as each one
 * finishes, its row fills in. Once all have finished, the card becomes a preview with the batch
 * total and a View button that opens the full results.
 */
export function BatchCard({
  initial,
  open,
  onToggle,
}: {
  initial: BatchView;
  /** Accordion: only the open card shows its receipts and actions; the header always shows status and total. */
  open: boolean;
  onToggle: () => void;
}) {
  const batch = { id: initial.id };
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const bodyId = `batch-${batch.id}-body`;
  const { view, settled, pollError, refresh } = useBatchPoll(batch.id, initial, { immediate: true });
  const [opening, startOpening] = useTransition();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const href = `/batches/${batch.id}`;

  // Fetch the results page in the background as soon as there's something to see
  useEffect(() => {
    if (settled) router.prefetch(href);
  }, [settled, href, router]);

  const receipts = view.receipts;
  const total = receipts.length;
  const done = receipts.filter((r) => r.status === "done").length;
  const failed = receipts.filter((r) => r.status === "failed").length;
  const retryable = receipts.filter((r) => canTryAgain(r, view.summaryStatus)).length;

  async function retry() {
    setRetrying(true);
    setRetryError(null);
    const error = await tryAgain(batch.id);
    if (error) setRetryError(error);
    else await refresh(); // the rows go back to skeletons and polling resumes
    setRetrying(false);
  }

  const title = !settled
    ? `Processing ${noun(total)}`
    : done === 0
      ? "Nothing could be extracted"
      : failed === 0
        ? total === 1
          ? "Receipt read"
          : `All ${total} receipts read`
        : `${done} of ${total} files read`;

  const subtitle = !settled
    ? `${done + failed} of ${total} finished · You can leave this page, progress is saved.`
    : done === 0
      ? retryable > 0
        ? "Something went wrong on our end. You can try again."
        : "The reason is listed against each receipt."
      : failed > 0
        ? `${failed} ${failed === 1 ? "file" : "files"} couldn’t be used, so ${failed === 1 ? "it isn’t" : "they aren’t"} in the total.`
        : `Finished at ${view.finishedAt ?? "—"}`;

  return (
    <section
      aria-label="Uploaded batch"
      aria-busy={!settled}
      className="overflow-hidden rounded-2xl border border-line bg-surface"
    >
      {/* Announces progress whether or not the card is open */}
      <p className="sr-only" aria-live="polite">
        {title}
      </p>
      <h2>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex w-full items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none sm:px-5"
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              {!settled && <Spinner className="size-3.5 shrink-0 text-primary-60" />}
              {title}
            </span>
            <span className={`mt-0.5 block text-[13px] ${pollError && !settled ? "text-warning" : "text-ink-3"}`}>
              {pollError && !settled ? "Can’t reach the server · retrying" : subtitle}
            </span>
            {view.uploadedAt && <span className="tabular mt-0.5 block text-[12px] text-ink-3">{view.uploadedAt}</span>}
          </span>
          {settled && view.totals && (
            <span className="tabular shrink-0 pt-px text-[15px] font-semibold text-ink">
              {formatNaira(view.totals.totalKobo)}
            </span>
          )}
          <svg
            className={`mt-0.5 size-4 shrink-0 text-ink-3 transition-transform duration-200 ease-out ${open ? "rotate-180" : ""}`}
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </h2>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            id={bodyId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { height: { duration: 0.26, ease: [0.23, 1, 0.32, 1] }, opacity: { duration: 0.18 } }
            }
            className="overflow-hidden"
          >
            <ul className="divide-y divide-line border-t border-line">
              {/* Keyed by position (upload order never changes), so rows persist when real ids replace placeholders */}
              {receipts.map((r, i) => (
                <PreviewRow key={i} receipt={r} />
              ))}
            </ul>

            {settled && (
              <footer className="animate-fade-in flex flex-col gap-3 border-t border-line bg-surface-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                {view.totals ? (
                  <p className="text-[13px] text-ink-2">
                    <span className="mr-2">Total</span>
                    <span className="tabular text-[17px] font-semibold text-ink">{formatNaira(view.totals.totalKobo)}</span>
                    {view.totals.counted !== total && (
                      <span className="text-ink-3"> · from {noun(view.totals.counted)}</span>
                    )}
                  </p>
                ) : (
                  <p className="text-[13px] text-ink-2">Nothing was extracted from this batch.</p>
                )}
                <div className="flex items-center gap-2">
                  {retryable > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={retrying}
                      loadingText="Starting…"
                      onClick={retry}
                      className="flex-1 sm:flex-none"
                    >
                      Try again
                    </Button>
                  )}
                  <Button
                    variant={view.totals ? "primary" : "secondary"}
                    size="sm"
                    loading={opening}
                    loadingText="Opening…"
                    onClick={() => startOpening(() => router.push(href))}
                    className="flex-1 sm:min-w-[88px] sm:flex-none"
                  >
                    View
                  </Button>
                </div>
              </footer>
            )}
            {settled && retryError && (
              <p role="alert" className="bg-surface-2 px-4 pb-3.5 text-[13px] text-danger sm:px-5">
                {retryError}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** One receipt: a skeleton of its result while it's being read, then the result (or the reason it failed). */
function PreviewRow({ receipt: r }: { receipt: Receipt }) {
  const working = r.status === "pending" || r.status === "processing";
  const failed = r.status === "failed";

  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:px-5">
      <span
        className={`grid size-9 shrink-0 place-items-center rounded-lg border ${
          failed ? "border-danger/15 bg-danger-soft text-danger" : "border-line bg-primary-10 text-primary-60"
        }`}
      >
        {r.kind === "pdf" ? <PdfIcon /> : <ImageIcon />}
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink" title={r.fileName}>
          {r.fileName}
        </p>
        {/* Keyed by state so the line cross-fades when the skeleton becomes the result */}
        <div key={r.status + r.delayed} className="animate-fade-in mt-1 text-[13px] leading-5">
          {working ? (
            r.delayed ? (
              <p className="text-warning">{DELAY_NOTICE}</p>
            ) : (
              <span className="skeleton block h-3 w-[min(220px,70%)]" aria-hidden="true" />
            )
          ) : failed ? (
            <p className="text-danger">{r.failure?.message}</p>
          ) : (
            <p className="truncate text-ink-2">
              {r.extracted?.merchant} · {r.extracted?.date} · {r.extracted?.category}
            </p>
          )}
        </div>
      </div>

      <div key={r.status} className="animate-fade-in flex shrink-0 items-center gap-3">
        {r.status === "done" && r.extracted ? (
          <span className="tabular text-sm font-semibold text-ink">{formatNaira(r.extracted.totalKobo)}</span>
        ) : working && !r.delayed ? (
          <>
            <span className="skeleton hidden h-3.5 w-16 sm:block" aria-hidden="true" />
            <StatusBadge status="processing" />
          </>
        ) : (
          <StatusBadge status={r.status} delayed={r.delayed} />
        )}
      </div>
    </li>
  );
}
