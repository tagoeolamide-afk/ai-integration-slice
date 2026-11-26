import type { ReceiptStatus } from "@/lib/batch-types";
import { Spinner } from "./spinner";

const STYLES: Record<ReceiptStatus, { label: string; className: string; dot?: string }> = {
  pending: { label: "Pending", className: "bg-ink/[0.05] text-ink-2", dot: "bg-ink-3" },
  processing: { label: "Processing", className: "bg-primary-10 text-primary-70" },
  done: { label: "Done", className: "bg-success-soft text-success", dot: "bg-success" },
  failed: { label: "Failed", className: "bg-danger-soft text-danger", dot: "bg-danger" },
};

/**
 * Job status pill. Retries are invisible ("Processing") until work has run past 2 minutes;
 * only then does the server mark it `delayed` and the pill reads "Retrying".
 */
export function StatusBadge({ status, delayed = false }: { status: ReceiptStatus; delayed?: boolean }) {
  const s = STYLES[status];
  const retrying = delayed && (status === "processing" || status === "pending");
  return (
    <span
      className={`tabular inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium ${
        retrying ? "bg-warning-soft text-warning" : s.className
      }`}
    >
      {status === "processing" || retrying ? (
        <Spinner className="size-3" />
      ) : (
        <span className={`size-1.5 rounded-full ${s.dot}`} />
      )}
      {retrying ? "Retrying" : s.label}
    </span>
  );
}
