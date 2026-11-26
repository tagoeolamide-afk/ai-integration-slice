import { query } from "@/server/db";
import { ExtractionSchema, type Extraction } from "@/server/ai/schemas";

/**
 * Deterministic batch numbers, computed by our code from validated extractions (never by a model).
 * Feeds both the summary screen and the Analyst model's input.
 */

export type CountedReceipt = {
  id: string;
  fileName: string;
  merchant: string;
  date: string | null; // ISO
  category: string;
  totalKobo: number;
  lineItemsSumKobo: number;
  lowConfidence: string[];
  missing: string[];
};

export type NotCounted = { id: string; fileName: string; reason: string };

export type BatchTotals = {
  totalKobo: number;
  includedCount: number;
  batchCount: number;
  period: { from: string | null; to: string | null };
  byCategory: { category: string; totalKobo: number; count: number }[];
  included: CountedReceipt[];
  excluded: NotCounted[];
  settled: boolean; // no receipt still pending/processing
};

type Row = {
  id: string;
  file_name: string;
  status: string;
  extraction: unknown;
  failure_message: string | null;
};

const FIELD_LABELS: Record<string, string> = {
  merchant: "merchant",
  date: "date",
  category: "category",
  payment_method: "payment method",
  receipt_number: "receipt number",
  subtotal_kobo: "subtotal",
  tax_kobo: "VAT",
  total_kobo: "total",
};

export async function computeTotals(batchId: string): Promise<BatchTotals> {
  const rows = await query<Row>(
    "SELECT id, file_name, status, extraction, failure_message FROM receipts WHERE batch_id = $1 ORDER BY position",
    [batchId],
  );

  const included: CountedReceipt[] = [];
  const excluded: NotCounted[] = [];

  for (const r of rows) {
    if (r.status === "failed") {
      excluded.push({ id: r.id, fileName: r.file_name, reason: r.failure_message ?? "Couldn’t be read." });
      continue;
    }
    if (r.status !== "done") continue;
    const parsed = ExtractionSchema.safeParse(r.extraction);
    if (!parsed.success) {
      excluded.push({ id: r.id, fileName: r.file_name, reason: "Its extracted data is unusable." });
      continue;
    }
    const x: Extraction = parsed.data;
    if (x.total_kobo.value === null) {
      excluded.push({ id: r.id, fileName: r.file_name, reason: "No total was found on the receipt." });
      continue;
    }
    const fields = Object.keys(FIELD_LABELS) as (keyof typeof FIELD_LABELS)[];
    included.push({
      id: r.id,
      fileName: r.file_name,
      merchant: x.merchant.value ?? r.file_name,
      date: x.date.value,
      category: x.category.value ?? "Other",
      totalKobo: x.total_kobo.value,
      lineItemsSumKobo: x.line_items.reduce((s, l) => s + l.amount_kobo, 0),
      lowConfidence: [
        ...fields
          .filter((f) => {
            const v = x[f as keyof Extraction] as { value: unknown; confidence: string };
            return v.value !== null && v.confidence === "low";
          })
          .map((f) => FIELD_LABELS[f]),
        ...x.line_items.filter((l) => l.confidence === "low").map((l) => `amount for “${l.description}”`),
      ],
      missing: fields
        .filter((f) => (x[f as keyof Extraction] as { value: unknown }).value === null)
        .map((f) => FIELD_LABELS[f]),
    });
  }

  const byCat = new Map<string, { totalKobo: number; count: number }>();
  for (const r of included) {
    const c = byCat.get(r.category) ?? { totalKobo: 0, count: 0 };
    c.totalKobo += r.totalKobo;
    c.count += 1;
    byCat.set(r.category, c);
  }
  const dates = included
    .map((r) => r.date)
    .filter((d): d is string => !!d)
    .sort();

  return {
    totalKobo: included.reduce((s, r) => s + r.totalKobo, 0),
    includedCount: included.length,
    batchCount: rows.length,
    period: { from: dates[0] ?? null, to: dates.at(-1) ?? null },
    byCategory: [...byCat.entries()]
      .map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.totalKobo - a.totalKobo),
    included,
    excluded,
    settled: rows.every((r) => r.status === "done" || r.status === "failed"),
  };
}
