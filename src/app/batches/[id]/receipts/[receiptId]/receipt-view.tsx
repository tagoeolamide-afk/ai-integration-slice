"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { AlertIcon, CheckCircleIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/spinner";
import { formatNaira } from "@/lib/money";
import { type Extraction, type Field, type ReceiptDetail } from "@/lib/receipt-detail";
import { DELAY_NOTICE } from "@/lib/status-copy";
import { tryAgain } from "@/lib/try-again";

export function ReceiptView({ receipt: r }: { receipt: ReceiptDetail }) {
  const batchId = r.batchId;
  const index = r.order.indexOf(r.id);
  const prev = r.order[index - 1];
  const next = r.order[index + 1];
  const href = (id: string) => `/batches/${batchId}/receipts/${id}`;

  return (
    <div>
      {/* Top bar */}
      <div className="flex items-center justify-between gap-4">
        <Link
          href={`/batches/${batchId}`}
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-primary-60"
        >
          <Chevron dir="left" /> Back to batch
        </Link>
        <nav aria-label="Receipts in this batch" className="flex items-center gap-2">
          <span className="tabular text-[13px] text-ink-3">
            {index + 1} of {r.order.length}
          </span>
          <PagerLink href={prev && href(prev)} label="Previous receipt" dir="left" />
          <PagerLink href={next && href(next)} label="Next receipt" dir="right" />
        </nav>
      </div>

      {r.status === "done" && r.extraction ? (
        <DoneView r={r} x={r.extraction} />
      ) : r.status === "failed" ? (
        <FailedView r={r} />
      ) : (
        <InProgressView r={r} />
      )}
    </div>
  );
}

/* ---------------------------------- Done --------------------------------- */

function DoneView({ r, x }: { r: ReceiptDetail; x: Extraction }) {
  const itemsSum = x.lineItems.reduce((s, l) => s + l.amountKobo, 0);
  const total = x.totalKobo.value;
  const diff = total === null ? null : itemsSum - total;

  const lowFields = (
    [
      ["Merchant", x.merchant],
      ["Date", x.date],
      ["Category", x.category],
      ["Payment method", x.paymentMethod],
      ["Receipt no.", x.receiptNumber],
      ["Total", x.totalKobo],
    ] as [string, Field<unknown>][]
  )
    .filter(([, f]) => f.value !== null && f.confidence === "low")
    .map(([k]) => k);
  const lowItems = x.lineItems.filter((l) => l.confidence === "low").map((l) => l.description);

  const checks: string[] = [
    ...lowFields.map((k) => `The model wasn’t sure about the ${k.toLowerCase()}.`),
    ...lowItems.map((d) => `The model wasn’t sure about the amount for “${d}”.`),
    ...(diff ? [`The line items add up to ${formatNaira(itemsSum)}, not the ${formatNaira(total!)} total.`] : []),
  ];

  return (
    <>
      <Header
        eyebrow={
          <>
            <span className="truncate">{r.fileName}</span>
            <StatusBadge status="done" />
          </>
        }
        title={x.merchant.value ?? "Unknown merchant"}
        aside={
          total !== null && (
            <div className="sm:text-right">
              <p className="text-[13px] text-ink-3">Total</p>
              <p className="tabular text-[30px] font-semibold leading-tight tracking-heading text-ink">
                {formatNaira(total)}
              </p>
            </div>
          )
        }
      />

      {checks.length > 0 && (
        <div className="mt-6 flex gap-3 rounded-xl border border-warning/20 bg-warning-soft px-4 py-3.5 text-warning">
          <AlertIcon className="mt-0.5 size-[18px] shrink-0" />
          <div className="text-[13px] leading-5">
            <p className="font-semibold">
              {checks.length === 1 ? "1 thing to check" : `${checks.length} things to check`} against the original
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-warning/90">
              {checks.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <Layout preview={<PreviewPanel r={r} />}>
        <Card title="Details">
          <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
            <FieldItem label="Merchant" field={x.merchant} />
            <FieldItem label="Date" field={x.date} />
            <FieldItem label="Category" field={x.category} />
            <FieldItem label="Payment method" field={x.paymentMethod} />
            <FieldItem label="Receipt no." field={x.receiptNumber} />
            <FieldItem label="Currency" field={{ value: "NGN (₦)", confidence: "high" }} />
          </dl>
        </Card>

        <Card title="Line items" flush>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[440px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-ink-3">
                  <th className="px-5 py-2.5 font-medium">Item</th>
                  <th className="px-3 py-2.5 text-right font-medium">Qty</th>
                  <th className="px-3 py-2.5 text-right font-medium">Unit price</th>
                  <th className="px-5 py-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {x.lineItems.map((l) => (
                  <tr key={l.description} className={l.confidence === "low" ? "bg-warning-soft/60" : ""}>
                    <td className="px-5 py-3 text-ink">
                      <span className="inline-flex items-center gap-2">
                        {l.description}
                        {l.confidence === "low" && <LowBadge />}
                      </span>
                    </td>
                    <td className="tabular px-3 py-3 text-right text-ink-2">{l.quantity}</td>
                    <td className="tabular px-3 py-3 text-right text-ink-2">{formatNaira(l.unitKobo)}</td>
                    <td className="tabular px-5 py-3 text-right font-medium text-ink">{formatNaira(l.amountKobo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="space-y-2 border-t border-line px-5 py-4 text-sm">
            <TotalRow label="Subtotal" field={x.subtotalKobo} />
            <TotalRow label="VAT" field={x.taxKobo} />
            <TotalRow label="Total" field={x.totalKobo} strong />
          </dl>
          {diff !== null && (
            <p
              className={`flex items-center gap-1.5 border-t border-line px-5 py-3 text-[13px] ${
                diff === 0 ? "text-success" : "text-warning"
              }`}
            >
              {diff === 0 ? <CheckCircleIcon /> : <AlertIcon />}
              {diff === 0
                ? "Line items add up to the total."
                : `Line items add up to ${formatNaira(itemsSum)}, ${formatNaira(Math.abs(diff))} ${
                    diff < 0 ? "less" : "more"
                  } than the total.`}
            </p>
          )}
        </Card>

        {r.extractedAt && (
          <p className="px-1 text-[13px] text-ink-3">
            Extracted {r.extractedAt}. Read-only: values come straight from the receipt.
          </p>
        )}
      </Layout>
    </>
  );
}

/* --------------------------------- Failed -------------------------------- */

function FailedView({ r }: { r: ReceiptDetail }) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const ours = r.failure?.code === "model_unavailable" || r.failure?.code === "invalid_output";

  // Re-run just this receipt, then follow its progress on the batch page
  async function retry() {
    setRetrying(true);
    setRetryError(null);
    const error = await tryAgain(r.batchId, [r.id]);
    if (error) {
      setRetryError(error);
      setRetrying(false);
    } else router.push(`/batches/${r.batchId}`);
  }
  const headline =
    r.failure?.code === "unreadable"
      ? "We couldn’t read this receipt"
      : r.failure?.code === "not_a_receipt"
        ? "This doesn’t look like a receipt"
        : "Something went wrong on our end";

  return (
    <>
      <Header
        eyebrow={
          <>
            <span className="truncate">{r.fileName}</span>
            <StatusBadge status="failed" />
          </>
        }
        title="We couldn’t read this receipt"
      />

      <Layout preview={<PreviewPanel r={r} />}>
        <section className="rounded-2xl border border-danger/20 bg-surface p-5">
          <div className="flex gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-danger-soft text-danger">
              <AlertIcon className="size-[18px]" />
            </span>
            <div>
              <h2 className="text-[17px] font-semibold text-ink">{headline}</h2>
              <p className="mt-1 text-sm leading-6 text-ink-2">{r.failure?.message}</p>
            </div>
          </div>
          {r.canTryAgain ? (
            <div className="mt-5 rounded-xl bg-surface-2 px-4 py-3.5 text-sm leading-6 text-ink-2">
              <p className="font-medium text-ink">What you can do</p>
              <p className="mt-0.5">Try again now. It counts toward your upload limit.</p>
              <Button size="sm" onClick={retry} loading={retrying} loadingText="Starting…" className="mt-3">
                Try again
              </Button>
              {retryError && (
                <p role="alert" className="mt-2 text-[13px] text-danger">
                  {retryError}
                </p>
              )}
            </div>
          ) : (
            <div className="mt-5 rounded-xl bg-surface-2 px-4 py-3.5 text-sm leading-6 text-ink-2">
              <p className="font-medium text-ink">What you can do</p>
              <p className="mt-0.5">
                {ours
                  ? "This batch already has a summary, so upload the receipt again in a new batch."
                  : r.failure?.code === "unreadable"
                    ? "Take a clearer photo in good light, with the whole receipt in frame, and upload it in a new batch."
                    : "Check that you picked the right file, then upload the receipt in a new batch."}
              </p>
              <Link href="/upload" className="mt-2 inline-block font-medium text-primary-60 hover:underline">
                Upload receipts
              </Link>
            </div>
          )}
          <p className="mt-4 text-[13px] text-ink-3">This receipt is left out of the batch summary.</p>
        </section>

      </Layout>
    </>
  );
}

/* -------------------------------- Pieces --------------------------------- */

function Header({ eyebrow, title, aside }: { eyebrow: ReactNode; title: string; aside?: ReactNode }) {
  return (
    <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="flex min-w-0 items-center gap-2 text-[13px] text-ink-3">{eyebrow}</p>
        <h1 className="mt-2 text-[28px] font-semibold leading-[1.15] text-ink">{title}</h1>
      </div>
      {aside}
    </div>
  );
}

function Layout({ children, preview }: { children: ReactNode; preview: ReactNode }) {
  return (
    <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <div className="space-y-4">{children}</div>
      <div className="row-start-1 lg:sticky lg:top-24 lg:row-start-auto">{preview}</div>
    </div>
  );
}

function PreviewPanel({ r }: { r: ReceiptDetail }) {
  const [broken, setBroken] = useState(false);
  return (
    <figure className="rounded-2xl border border-line bg-surface p-3">
      <div className="overflow-hidden rounded-xl bg-paper">
        {r.kind === "pdf" ? (
          <object data={r.fileUrl} type="application/pdf" className="h-[480px] w-full" aria-label={r.fileName}>
            <PreviewFallback r={r} text="This browser can’t show PDFs inline." />
          </object>
        ) : broken ? (
          <PreviewFallback
            r={r}
            text={
              r.mimeType === "image/heic" ? "This browser can’t display HEIC images." : "The image couldn’t be shown."
            }
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked file; not for the image optimizer
          <img
            src={r.fileUrl}
            alt={`Original receipt: ${r.fileName}`}
            className="max-h-[560px] w-full object-contain"
            onError={() => setBroken(true)}
          />
        )}
      </div>
      <figcaption className="flex items-center justify-between gap-2 px-1 pb-0.5 pt-3 text-[12px] text-ink-3">
        <span className="truncate">Original · {r.fileName}</span>
        <span className="tabular shrink-0">{r.sizeLabel}</span>
      </figcaption>
    </figure>
  );
}

function Card({ title, children, flush }: { title: string; children: ReactNode; flush?: boolean }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <h2 className={`text-[15px] font-semibold text-ink ${flush ? "px-5 pb-3 pt-5" : "px-5 pt-5"}`}>{title}</h2>
      <div className={flush ? "" : "p-5 pt-4"}>{children}</div>
    </section>
  );
}

function FieldItem({ label, field }: { label: string; field: Field<string> }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-ink-3">{label}</dt>
      <dd className="mt-1 flex min-w-0 items-center gap-2 text-sm">
        {field.value === null ? (
          <NotFound />
        ) : (
          <>
            <span className="truncate text-ink">{field.value}</span>
            {field.confidence === "low" && <LowBadge />}
          </>
        )}
      </dd>
    </div>
  );
}

function TotalRow({ label, field, strong }: { label: string; field: Field<number>; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className={strong ? "font-semibold text-ink" : "text-ink-2"}>{label}</dt>
      <dd className={`tabular flex items-center gap-2 ${strong ? "text-[15px] font-semibold text-ink" : "text-ink"}`}>
        {field.confidence === "low" && field.value !== null && <LowBadge />}
        {field.value === null ? <NotFound /> : formatNaira(field.value)}
      </dd>
    </div>
  );
}

function NotFound() {
  return <span className="text-ink-3">Not on receipt</span>;
}

function LowBadge() {
  return (
    <span
      title="The model wasn’t confident about this value. Check it against the original."
      className="inline-flex h-5 shrink-0 items-center rounded-full bg-warning-soft px-2 text-[11px] font-medium text-warning ring-1 ring-warning/20"
    >
      Check
    </span>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg className="size-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d={dir === "left" ? "M10 4 6 8l4 4" : "m6 4 4 4-4 4"}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PagerLink({ href, label, dir }: { href?: string; label: string; dir: "left" | "right" }) {
  const cls = "grid size-8 place-items-center rounded-lg border border-line bg-surface";
  if (!href)
    return (
      <span className={`${cls} text-ink-3/50`} aria-disabled="true" aria-label={label}>
        <Chevron dir={dir} />
      </span>
    );
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={`${cls} text-ink-2 transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-primary-60`}
    >
      <Chevron dir={dir} />
    </Link>
  );
}

function PreviewFallback({ r, text }: { r: ReceiptDetail; text: string }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center text-sm text-ink-2">
      <p>{text}</p>
      <a href={r.fileUrl} target="_blank" rel="noopener" className="mt-2 font-medium text-primary-60 hover:underline">
        Open the original
      </a>
    </div>
  );
}

/** Opened while the receipt is still pending/processing: say so plainly. */
function InProgressView({ r }: { r: ReceiptDetail }) {
  return (
    <>
      <Header
        eyebrow={
          <>
            <span className="truncate">{r.fileName}</span>
            <StatusBadge status={r.status} delayed={r.delayed} />
          </>
        }
        title={r.status === "pending" ? "Waiting to be read" : "Being read now"}
      />
      <Layout preview={<PreviewPanel r={r} />}>
        <section className="rounded-2xl border border-line bg-surface p-5">
          <p className="flex items-center gap-2 text-sm text-ink-2">
            <Spinner className="size-4 text-primary-60" />
            {r.delayed
              ? DELAY_NOTICE
              : r.status === "pending"
                ? "This receipt is queued. Its details will appear here once it has been read."
                : "The receipt is being read. Its details will appear here when it finishes."}
          </p>
          <Link
            href={`/batches/${r.batchId}`}
            className="mt-3 inline-block text-sm font-medium text-primary-60 hover:underline"
          >
            Watch progress on the batch page
          </Link>
        </section>
      </Layout>
    </>
  );
}
