"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { config } from "@config";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { AlertIcon, ImageIcon, PdfIcon } from "@/components/ui/icons";
import { formatNaira } from "@/lib/money";
import type { BatchView as BatchData, Receipt, ReceiptStatus } from "@/lib/batch-types";
import { DELAY_NOTICE } from "@/lib/status-copy";

const POLL_MS = config.ui.pollMs;

/**
 * Processing screen. Starts from server-rendered data, then polls GET /api/batches/:id every
 * 2s while any receipt is pending or processing. Stops polling once the batch has settled.
 */
export function BatchView({ initial }: { initial: BatchData }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [lastPoll, setLastPoll] = useState(() => Date.now());
  const [pollError, setPollError] = useState(false);
  const [summarising, setSummarising] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const batchId = view.id;
  const receipts = view.receipts;
  const isSettled = receipts.every((r) => r.status === "done" || r.status === "failed");

  useEffect(() => {
    if (isSettled) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/batches/${batchId}`, { cache: "no-store" });
        if (res.status === 401) return router.replace("/sign-in");
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as BatchData;
        if (stopped) return;
        setView(data);
        setLastPoll(Date.now());
        setPollError(false);
      } catch {
        if (!stopped) setPollError(true);
      }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [isSettled, batchId, router]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const summaryExists =
    view.summaryStatus === "done" || view.summaryStatus === "pending" || view.summaryStatus === "processing";

  async function summarise() {
    if (summaryExists) return router.push(`/batches/${batchId}/summary`);
    setSummarising(true);
    setSummaryError(null);
    try {
      const res = await fetch(`/api/batches/${batchId}/summary`, { method: "POST" });
      if (res.ok) return router.push(`/batches/${batchId}/summary`);
      const body = await res.json().catch(() => null);
      setSummaryError(body?.error?.message ?? "Couldn’t start the summary. Try again.");
    } catch {
      setSummaryError("Couldn’t reach the server. Check your connection and try again.");
    }
    setSummarising(false);
  }

  const count = (s: ReceiptStatus) => receipts.filter((r) => r.status === s).length;
  const counts = {
    done: count("done"),
    processing: count("processing"),
    pending: count("pending"),
    failed: count("failed"),
  };
  const total = receipts.length;
  const active = counts.pending + counts.processing;
  const settled = active === 0;

  const title = !settled
    ? `Processing ${total} receipts`
    : counts.done === 0
      ? "No receipts could be read"
      : counts.failed === 0
        ? `All ${total} receipts read`
        : `${counts.done} of ${total} receipts read`;

  const subtitle = !settled
    ? "Each receipt is read in the background. You can leave this page; progress is saved."
    : counts.done === 0
      ? "Nothing was extracted, so there’s nothing to summarise."
      : counts.failed === 0
        ? "Every receipt was read. You can now summarise the batch."
        : `${counts.failed} couldn’t be read. A summary will only include the ${counts.done} that were.`;

  const canSummarise = settled && counts.done > 0;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] text-ink-3">Batch uploaded {view.uploadedAt}</p>
          <h1 className="mt-1.5 text-[28px] font-semibold leading-[1.15] text-ink">{title}</h1>
          <p className="mt-2 max-w-[520px] text-[15px] text-ink-2">{subtitle}</p>
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:items-end">
          <Button
            disabled={!canSummarise}
            loading={summarising}
            loadingText="Starting…"
            onClick={summarise}
            className="sm:min-w-[180px]"
          >
            {summaryExists ? "View summary" : "Summarise batch"}
          </Button>
          {!settled && (
            <span className="text-center text-[12px] text-ink-3 sm:text-right">
              Available when every receipt finishes
            </span>
          )}
          {summaryError && (
            <span role="alert" className="max-w-[260px] text-center text-[12px] text-danger sm:text-right">
              {summaryError}
            </span>
          )}
        </div>
      </div>

      {settled && counts.done === 0 && (
        <div
          role="alert"
          className="mt-6 flex gap-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3.5 text-danger"
        >
          <AlertIcon className="mt-0.5 size-[18px] shrink-0" />
          <div className="text-[13px] leading-5">
            <p className="font-semibold">None of these receipts could be read.</p>
            <p className="mt-0.5 text-danger/90">
              The reason for each one is listed below. Nothing was extracted and no summary can be made from this batch.
              You can upload the receipts again as a new batch.
            </p>
            <Link href="/upload" className="mt-2 inline-block font-semibold underline underline-offset-2">
              Upload receipts
            </Link>
          </div>
        </div>
      )}

      {/* Roll-up */}
      <section aria-label="Batch progress" className="mt-8 rounded-2xl border border-line bg-surface p-5">
        <SegmentBar counts={counts} total={total} />
        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <dl className="grid grid-cols-4 gap-4 sm:gap-8">
            <Stat label="Done" value={counts.done} dot="bg-success" />
            <Stat label="Processing" value={counts.processing} dot="bg-primary-60" />
            <Stat label="Pending" value={counts.pending} dot="bg-ink-3" />
            <Stat label="Failed" value={counts.failed} dot="bg-danger" />
          </dl>
          <p className="text-[12px] text-ink-3" aria-live="polite">
            {settled ? (
              `Finished at ${view.finishedAt ?? "—"}`
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span className="relative flex size-2">
                  <span
                    className={`absolute inline-flex size-full animate-ping rounded-full opacity-60 ${pollError ? "bg-warning" : "bg-primary-50"}`}
                  />
                  <span
                    className={`relative inline-flex size-2 rounded-full ${pollError ? "bg-warning" : "bg-primary-60"}`}
                  />
                </span>
                {pollError
                  ? "Can’t reach the server · retrying"
                  : `Live · updated ${Math.max(0, Math.round((now - lastPoll) / 1000))}s ago`}
              </span>
            )}
          </p>
        </div>
      </section>

      {/* Receipts */}
      <section aria-label="Receipts" className="mt-4 overflow-hidden rounded-2xl border border-line bg-surface">
        <ul className="divide-y divide-line">
          {receipts.map((r, i) => (
            <ReceiptRow
              key={r.id}
              receipt={r}
              queuePosition={receipts.slice(0, i).filter((x) => x.status === "pending").length + 1}
              href={`/batches/${batchId}/receipts/${r.id}`}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

function SegmentBar({ counts, total }: { counts: Record<ReceiptStatus, number>; total: number }) {
  const segments: { key: ReceiptStatus; className: string }[] = [
    { key: "done", className: "bg-success" },
    { key: "failed", className: "bg-danger" },
    { key: "processing", className: "bg-primary-60" },
    { key: "pending", className: "bg-ink/[0.08]" },
  ];
  return (
    <div
      className="flex h-2 gap-[3px]"
      role="img"
      aria-label={`${counts.done} done, ${counts.processing} processing, ${counts.pending} pending, ${counts.failed} failed`}
    >
      {segments.map(
        (s) =>
          counts[s.key] > 0 && (
            <div
              key={s.key}
              className={`h-full rounded-full transition-[flex-grow] duration-500 ease-out ${s.className}`}
              style={{ flexGrow: counts[s.key] / total, flexBasis: 0 }}
            />
          ),
      )}
    </div>
  );
}

function Stat({ label, value, dot }: { label: string; value: number; dot: string }) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-[12px] text-ink-3">
        <span className={`size-1.5 rounded-full ${dot}`} />
        {label}
      </dt>
      <dd className="tabular mt-1 text-[22px] font-semibold leading-none tracking-heading text-ink">{value}</dd>
    </div>
  );
}

function ReceiptRow({
  receipt: r,
  queuePosition,
  href,
}: {
  receipt: Receipt;
  queuePosition: number;
  href: string;
}) {
  const clickable = r.status === "done" || r.status === "failed";

  const detail = (() => {
    switch (r.status) {
      case "pending":
        if (r.delayed) return <span className="text-warning">{DELAY_NOTICE}</span>;
        return <span className="text-ink-3">Waiting in queue · #{queuePosition}</span>;
      case "processing":
        if (r.delayed) return <span className="text-warning">{DELAY_NOTICE}</span>;
        return <span className="text-primary-70">Reading receipt…</span>;
      case "done":
        return (
          <span className="text-ink-2">
            {r.extracted?.merchant} · {r.extracted?.date} · {r.extracted?.category}
          </span>
        );
      case "failed":
        return <span className="text-danger">{r.failure?.message}</span>;
    }
  })();

  const body = (
    <>
      <span
        className={`grid size-10 shrink-0 place-items-center rounded-lg border ${
          r.status === "failed"
            ? "border-danger/15 bg-danger-soft text-danger"
            : "border-line bg-primary-10 text-primary-60"
        }`}
      >
        {r.kind === "pdf" ? <PdfIcon /> : <ImageIcon />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink" title={r.fileName}>
          {r.fileName}
        </p>
        <p className="mt-0.5 text-[13px] leading-5">{detail}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-4">
        {r.status === "done" && r.extracted && (
          <span className="tabular text-sm font-semibold text-ink">{formatNaira(r.extracted.totalKobo)}</span>
        )}
        <StatusBadge status={r.status} delayed={r.delayed} />
      </div>
      {clickable && (
        <svg
          className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path d="m6 4 4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </>
  );

  return (
    <li>
      {clickable ? (
        <Link
          href={href}
          className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none sm:px-5"
        >
          {body}
        </Link>
      ) : (
        <div className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
          {body}
          <span className="size-4 shrink-0" aria-hidden="true" />
        </div>
      )}
    </li>
  );
}
