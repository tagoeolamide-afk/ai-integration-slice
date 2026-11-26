"use client";

import Link from "next/link";
import { Spinner } from "@/components/ui/spinner";
import { UploadIcon } from "@/components/ui/icons";
import { formatNaira } from "@/lib/money";
import type { BatchListItem } from "@/lib/batch-types";

export function BatchList({ batches }: { batches: BatchListItem[] }) {
  if (batches.length === 0) return <EmptyState />;

  return (
    <section aria-label="Batches" className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_140px_20px] gap-4 border-b border-line px-5 py-2.5 text-[12px] font-medium text-ink-3 md:grid">
        <span>Batch</span>
        <span>Status</span>
        <span className="text-right">Total</span>
        <span />
      </div>
      <ul className="divide-y divide-line">
        {batches.map((b) => (
          <BatchRow key={b.id} batch={b} />
        ))}
      </ul>
    </section>
  );
}

function batchStatus(b: BatchListItem) {
  const total = b.counts.done + b.counts.processing + b.counts.pending + b.counts.failed;
  const active = b.counts.processing + b.counts.pending;
  if (active > 0)
    return {
      label: `Processing · ${b.counts.done} of ${total} done`,
      className: "bg-primary-10 text-primary-70",
      icon: <Spinner className="size-3" />,
    };
  if (b.counts.done === 0)
    return { label: "Failed · nothing could be read", className: "bg-danger-soft text-danger", dot: "bg-danger" };
  if (b.counts.failed > 0)
    return {
      label: `Completed with ${b.counts.failed} failed`,
      className: "bg-warning-soft text-warning",
      dot: "bg-warning",
    };
  return { label: "Complete", className: "bg-success-soft text-success", dot: "bg-success" };
}

function BatchRow({ batch: b }: { batch: BatchListItem }) {
  const total = b.counts.done + b.counts.processing + b.counts.pending + b.counts.failed;
  const status = batchStatus(b);
  const segments = [
    { n: b.counts.done, c: "bg-success" },
    { n: b.counts.failed, c: "bg-danger" },
    { n: b.counts.processing, c: "bg-primary-60" },
    { n: b.counts.pending, c: "bg-ink/[0.08]" },
  ];

  return (
    <li>
      <Link
        href={`/batches/${b.id}`}
        className="group grid grid-cols-[minmax(0,1fr)_20px] items-center gap-x-4 gap-y-3 px-5 py-4 transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_140px_20px]"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ink">{b.uploadedAt}</p>
          <p className="mt-0.5 text-[13px] text-ink-3">
            {total} {total === 1 ? "receipt" : "receipts"}
            {b.summary === "done" && " · Summary ready"}
          </p>
        </div>

        <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto">
          <span
            className={`tabular inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium ${status.className}`}
          >
            {status.icon ?? <span className={`size-1.5 rounded-full ${status.dot}`} />}
            {status.label}
          </span>
          <div className="mt-2 flex h-1.5 max-w-[200px] gap-[2px]" aria-hidden="true">
            {segments.map(
              (s, i) =>
                s.n > 0 && (
                  <span key={i} className={`h-full rounded-full ${s.c}`} style={{ flexGrow: s.n, flexBasis: 0 }} />
                ),
            )}
          </div>
        </div>

        <p className="tabular col-start-1 row-start-3 text-sm md:col-start-auto md:row-start-auto md:text-right">
          {b.totalKobo !== null ? (
            <span className="font-semibold text-ink">{formatNaira(b.totalKobo)}</span>
          ) : (
            <span className="text-ink-3">{b.counts.processing + b.counts.pending > 0 ? "Still processing" : "—"}</span>
          )}
        </p>

        <svg
          className="col-start-2 row-start-1 size-4 text-ink-3 transition-transform group-hover:translate-x-0.5 md:col-start-auto md:row-start-auto"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path d="m6 4 4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Link>
    </li>
  );
}

function EmptyState() {
  return (
    <section className="flex flex-col items-center rounded-2xl border border-line bg-surface px-6 py-16 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-primary-10 text-primary-60 ring-1 ring-primary-20">
        <UploadIcon className="size-[22px]" />
      </span>
      <h2 className="mt-4 text-[17px] font-semibold text-ink">No batches yet</h2>
      <p className="mt-1 max-w-[340px] text-sm text-ink-2">
        Each time you upload receipts, they’re grouped into a batch you can come back to here.
      </p>
      <Link
        href="/upload"
        className="mt-6 inline-flex h-12 items-center justify-center rounded-xl bg-primary-60 px-5 text-[15px] font-medium text-white transition-colors hover:bg-primary-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-60"
      >
        Upload receipts
      </Link>
    </section>
  );
}
