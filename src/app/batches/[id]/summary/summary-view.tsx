"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { config } from "@config";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AlertIcon, CheckCircleIcon } from "@/components/ui/icons";
import { formatNaira } from "@/lib/money";
import { DELAY_NOTICE } from "@/lib/status-copy";
import type { Flag, SummaryAnalysis, SummaryTotals, SummaryView as SummaryData } from "@/lib/summary";

const POLL_MS = config.ui.pollMs;

/**
 * Summary screen. Totals (computed by our code) always show; the AI overview + flags follow the
 * summary job's real status, polled every 2s while it's pending or processing.
 */
export function SummaryView({ initial }: { initial: SummaryData }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [offset, setOffset] = useState(() => initial.serverNow - Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const batchId = view.batchId;
  const totals = view.totals;
  const running = view.status === "pending" || view.status === "processing";

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/batches/${batchId}/summary`, { cache: "no-store" });
        if (res.status === 401) return router.replace("/sign-in");
        if (res.ok) {
          const data = (await res.json()) as SummaryData;
          if (stopped) return;
          setView(data);
          setOffset(data.serverNow - Date.now());
        }
      } catch {
        /* keep polling; the generating card stays honest about elapsed time */
      }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [running, batchId, router]);

  // The user-triggered follow-up action (also used for "Try again")
  async function summarise() {
    setStarting(true);
    setStartError(null);
    try {
      const res = await fetch(`/api/batches/${batchId}/summary`, { method: "POST" });
      if (res.ok) {
        setView((v) => ({ ...v, status: "pending", startedAt: null, failureMessage: null, analysis: null }));
      } else {
        const body = await res.json().catch(() => null);
        setStartError(body?.error?.message ?? "Couldn’t start the summary. Try again.");
      }
    } catch {
      setStartError("Couldn’t reach the server. Check your connection and try again.");
    }
    setStarting(false);
  }

  const elapsed = view.startedAt ? Math.max(0, Math.floor((now + offset - view.startedAt) / 1000)) : 0;
  const hasTotals = totals.includedCount > 0;
  const top = totals.byCategory[0];
  const topShare = hasTotals && top ? Math.round((top.totalKobo / totals.totalKobo) * 100) : 0;
  const analysis = view.status === "done" ? view.analysis : null;

  return (
    <div>
      <Link
        href={`/batches/${batchId}`}
        className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-primary-60"
      >
        <svg className="size-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M10 4 6 8l4 4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Back to batch
      </Link>

      {/* Header + hero number */}
      <div className="mt-8">
        <p className="text-[13px] text-ink-3">Expense summary · Batch uploaded {view.uploadedAt}</p>
        <h1 className="tabular mt-2 text-[40px] font-semibold leading-none text-ink">
          {formatNaira(totals.totalKobo)}
        </h1>
        <p className="mt-3 text-[15px] text-ink-2">
          Spent across {totals.includedCount} {totals.includedCount === 1 ? "receipt" : "receipts"} ·{" "}
          {totals.periodLabel}
        </p>
      </div>

      <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
        <Tile label="Receipts counted" value={`${totals.includedCount} of ${totals.batchCount}`} />
        <Tile label="Period" value={totals.periodLabel} />
        <Tile label="Largest category" value={hasTotals && top ? `${top.category} · ${topShare}%` : "—"} />
        <Tile
          label="Average receipt"
          value={hasTotals ? formatNaira(Math.round(totals.totalKobo / totals.includedCount)) : "—"}
        />
      </dl>

      <div className="mt-4 space-y-4">
        {/* AI: overview — follows the real job status */}
        {running && (
          <GeneratingCard
            count={totals.includedCount}
            elapsed={elapsed}
            waiting={view.status === "pending" && !view.startedAt}
            delayed={view.delayed}
          />
        )}
        {view.status === "failed" && (
          <FailedCard message={view.failureMessage} onRetry={summarise} retrying={starting} error={startError} />
        )}
        {view.status === "done" && analysis && <OverviewCard analysis={analysis} />}
        {view.status === "none" && (
          <IdleCard
            receiptsActive={view.receiptsActive}
            nothingToSummarise={!hasTotals}
            onStart={summarise}
            starting={starting}
            error={startError}
          />
        )}

        {/* Code: categories */}
        {hasTotals && (
          <Card title="Spending by category" source="Calculated from your receipts">
            <CategoryBars totals={totals} />
          </Card>
        )}

        {/* AI: flags */}
        {analysis && analysis.flags.length > 0 && (
          <Card title="Worth a look" source="Flagged by AI">
            <ul className="divide-y divide-line">
              {analysis.flags.map((f) => (
                <FlagRow key={f.title} flag={f} batchId={batchId} />
              ))}
            </ul>
          </Card>
        )}

        {/* Code: receipts */}
        <ReceiptsCard totals={totals} batchId={batchId} />
      </div>
    </div>
  );
}

/* ------------------------------- AI states ------------------------------- */

function GeneratingCard({
  count,
  elapsed,
  waiting,
  delayed,
}: {
  count: number;
  elapsed: number;
  waiting: boolean;
  delayed: boolean;
}) {
  return (
    <section
      aria-live="polite"
      className={`rounded-2xl border bg-surface p-5 ${delayed ? "border-warning/30" : "border-primary-20"}`}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-ink">Writing your summary</h2>
        {delayed ? (
          <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-warning-soft px-2.5 text-[12px] font-medium text-warning">
            <Spinner className="size-3" />
            Retrying
          </span>
        ) : (
          <span className="tabular text-[12px] text-ink-3">{waiting ? "Queued" : `${elapsed}s`}</span>
        )}
      </div>
      {delayed && <p className="mt-2 text-sm leading-6 text-warning">{DELAY_NOTICE}</p>}
      <ol className="mt-4 space-y-3 text-sm">
        <li className="flex items-center gap-2.5 text-ink-2">
          <CheckCircleIcon className="size-4 text-success" />
          Totals calculated from {count} receipts
        </li>
        <li className="flex items-center gap-2.5 text-ink">
          <Spinner className="size-4 text-primary-60" />
          Reading the receipts for an overview and anything worth checking
        </li>
      </ol>
      <div className="mt-5 space-y-2" aria-hidden="true">
        <div className="h-2.5 w-full animate-pulse rounded-full bg-primary-10" />
        <div className="h-2.5 w-[92%] animate-pulse rounded-full bg-primary-10" />
        <div className="h-2.5 w-[64%] animate-pulse rounded-full bg-primary-10" />
      </div>
    </section>
  );
}

function FailedCard({
  message,
  onRetry,
  retrying,
  error,
}: {
  message: string | null;
  onRetry: () => void;
  retrying: boolean;
  error: string | null;
}) {
  return (
    <section role="alert" className="rounded-2xl border border-danger/20 bg-surface p-5">
      <div className="flex gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-danger-soft text-danger">
          <AlertIcon className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-ink">The summary couldn’t be written</h2>
          <p className="mt-1 text-sm leading-6 text-ink-2">
            {message ?? "Something went wrong while writing the summary."} The totals and categories below are
            calculated directly from your receipts and aren’t affected.
          </p>
          <Button variant="secondary" onClick={onRetry} loading={retrying} loadingText="Starting…" className="mt-4">
            Try again
          </Button>
          {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
        </div>
      </div>
    </section>
  );
}

function IdleCard({
  receiptsActive,
  nothingToSummarise,
  onStart,
  starting,
  error,
}: {
  receiptsActive: boolean;
  nothingToSummarise: boolean;
  onStart: () => void;
  starting: boolean;
  error: string | null;
}) {
  const disabled = receiptsActive || nothingToSummarise;
  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <h2 className="text-[15px] font-semibold text-ink">No summary yet</h2>
      <p className="mt-1 text-sm leading-6 text-ink-2">
        {receiptsActive
          ? "Some receipts are still being read. You can summarise once every receipt has finished."
          : nothingToSummarise
            ? "No receipt in this batch could be read, so there’s nothing to summarise."
            : "Get an overview of this batch and anything worth checking, written from the extracted data."}
      </p>
      <Button onClick={onStart} disabled={disabled} loading={starting} loadingText="Starting…" className="mt-4">
        Summarise batch
      </Button>
      {error && <p className="mt-2 text-[13px] text-danger">{error}</p>}
    </section>
  );
}

function OverviewCard({ analysis }: { analysis: SummaryAnalysis }) {
  return (
    <Card title="Overview" source="Written by AI from the extracted data">
      <p className="text-[15px] leading-7 text-ink">{analysis.overview}</p>
      <p className="mt-4 text-[12px] text-ink-3">
        Generated {analysis.generatedAt} · took {analysis.durationLabel}
      </p>
    </Card>
  );
}

/* --------------------------------- Pieces -------------------------------- */

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface px-4 py-4 sm:px-5">
      <dt className="text-[12px] text-ink-3">{label}</dt>
      <dd className="tabular mt-1.5 truncate text-[17px] font-semibold tracking-heading text-ink">{value}</dd>
    </div>
  );
}

function Card({ title, source, children }: { title: string; source?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {source && <span className="text-[12px] text-ink-3">{source}</span>}
      </div>
      {children}
    </section>
  );
}

function CategoryBars({ totals }: { totals: SummaryTotals }) {
  const max = Math.max(...totals.byCategory.map((c) => c.totalKobo));
  return (
    <ul className="space-y-1">
      {totals.byCategory.map((c) => {
        const share = Math.round((c.totalKobo / totals.totalKobo) * 100);
        const tip = `${c.category}: ${formatNaira(c.totalKobo)} · ${c.count} ${c.count === 1 ? "receipt" : "receipts"} · ${share}% of spend`;
        return (
          <li
            key={c.category}
            title={tip}
            className="group grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-4 gap-y-1 rounded-lg px-2 py-2 hover:bg-surface-2 sm:grid-cols-[120px_minmax(0,1fr)_150px]"
          >
            <span className="truncate text-sm text-ink">{c.category}</span>
            <span className="h-2.5 rounded-[4px] bg-primary-10">
              <span
                className="block h-full rounded-[4px] bg-primary-60 transition-colors group-hover:bg-primary-70"
                style={{ width: `${(c.totalKobo / max) * 100}%` }}
              />
            </span>
            <span className="tabular col-start-2 text-[13px] text-ink-2 sm:col-start-auto sm:text-right">
              <span className="font-medium text-ink">{formatNaira(c.totalKobo)}</span>
              <span className="ml-2 text-ink-3">{share}%</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function FlagRow({ flag, batchId }: { flag: Flag; batchId: string }) {
  const tone = flag.kind === "excluded" ? "text-danger bg-danger-soft" : "text-warning bg-warning-soft";
  return (
    <li className="flex gap-3 py-3.5 first:pt-0 last:pb-0">
      <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-full ${tone}`}>
        <AlertIcon className="size-4" />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">{flag.title}</p>
        <p className="mt-0.5 leading-6 text-ink-2">{flag.detail}</p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-[13px]">
          {flag.receiptIds.map((id) => (
            <Link
              key={id}
              href={`/batches/${batchId}/receipts/${id}`}
              className="font-medium text-primary-60 hover:underline"
            >
              View receipt
              {flag.receiptIds.length > 1 ? ` ${flag.receiptIds.indexOf(id) + 1}` : ""}
            </Link>
          ))}
        </p>
      </div>
    </li>
  );
}

function ReceiptsCard({ totals, batchId }: { totals: SummaryTotals; batchId: string }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-5 pb-3 pt-5">
        <h2 className="text-[15px] font-semibold text-ink">Receipts in this summary</h2>
        <span className="text-[12px] text-ink-3">{totals.includedCount} counted</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="border-y border-line text-left text-[12px] text-ink-3">
              <th className="px-5 py-2.5 font-medium">Merchant</th>
              <th className="px-3 py-2.5 font-medium">Date</th>
              <th className="px-3 py-2.5 font-medium">Category</th>
              <th className="px-5 py-2.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {totals.included.map((r) => (
              <tr key={r.id} className="hover:bg-surface-2">
                <td className="px-5 py-3">
                  <Link
                    href={`/batches/${batchId}/receipts/${r.id}`}
                    className="font-medium text-ink hover:text-primary-60"
                  >
                    {r.merchant}
                  </Link>
                </td>
                <td className="px-3 py-3 text-ink-2">{r.date}</td>
                <td className="px-3 py-3 text-ink-2">{r.category}</td>
                <td className="tabular px-5 py-3 text-right font-medium text-ink">{formatNaira(r.totalKobo)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-line">
              <td colSpan={3} className="px-5 py-3 font-semibold text-ink">
                Total
              </td>
              <td className="tabular px-5 py-3 text-right font-semibold text-ink">{formatNaira(totals.totalKobo)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {totals.excluded.length > 0 && (
        <div className="border-t border-line bg-surface-2 px-5 py-4">
          <p className="text-[13px] font-medium text-ink">Not counted ({totals.excluded.length})</p>
          <ul className="mt-2 space-y-1.5 text-[13px]">
            {totals.excluded.map((r) => (
              <li key={r.id} className="flex flex-wrap gap-x-2">
                <Link
                  href={`/batches/${batchId}/receipts/${r.id}`}
                  className="font-medium text-ink-2 hover:text-primary-60"
                >
                  {r.fileName}
                </Link>
                <span className="text-danger">{r.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
