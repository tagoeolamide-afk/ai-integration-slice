"use client";

import { useEffect, useState } from "react";
import { formatNaira } from "@/lib/money";

type Receipt = {
  merchant: string;
  address: string;
  stamp: string;
  date: string;
  category: string;
  lines: { item: string; kobo: number }[];
};

// Fictional merchants — sample data for the sign-in illustration only.
const RECEIPTS: Receipt[] = [
  {
    merchant: "Lekki Fresh Mart",
    address: "Admiralty Way, Lagos",
    stamp: "14/11/2026 · 17:42",
    date: "14 Nov 2026",
    category: "Groceries",
    lines: [
      { item: "Basmati rice 5kg", kobo: 1_120_000 },
      { item: "Groundnut oil 3L", kobo: 540_000 },
      { item: "Eggs (crate)", kobo: 185_000 },
    ],
  },
  {
    merchant: "Mama Ronke's Kitchen",
    address: "Allen Avenue, Ikeja",
    stamp: "18/11/2026 · 13:05",
    date: "18 Nov 2026",
    category: "Meals",
    lines: [
      { item: "Jollof & chicken x2", kobo: 900_000 },
      { item: "Fried plantain", kobo: 120_000 },
      { item: "Zobo 50cl x2", kobo: 100_000 },
    ],
  },
  {
    merchant: "Swift Fuel Station",
    address: "Ring Road, Ibadan",
    stamp: "19/11/2026 · 08:21",
    date: "19 Nov 2026",
    category: "Fuel",
    lines: [{ item: "PMS 30.00L @ 1,050", kobo: 3_150_000 }],
  },
  {
    merchant: "Wuse Print Hub",
    address: "Aminu Kano Cres, Abuja",
    stamp: "20/11/2026 · 11:48",
    date: "20 Nov 2026",
    category: "Office supplies",
    lines: [
      { item: "A4 paper ream x2", kobo: 900_000 },
      { item: "Toner cartridge", kobo: 4_500_000 },
      { item: "Spiral binding", kobo: 250_000 },
    ],
  },
  {
    merchant: "Eko Bay Suites",
    address: "Ozumba Mbadiwe, V.I.",
    stamp: "21/11/2026 · 12:00",
    date: "21 Nov 2026",
    category: "Lodging",
    lines: [
      { item: "Deluxe room, 1 night", kobo: 8_500_000 },
      { item: "VAT 7.5%", kobo: 637_500 },
    ],
  },
];

type Row =
  | { kind: "title" | "center"; left: string }
  | { kind: "line" | "total"; left: string; right: string }
  | { kind: "divider" };

const amount = (kobo: number) => (kobo / 100).toLocaleString("en-NG");
const total = (r: Receipt) => r.lines.reduce((s, l) => s + l.kobo, 0);

function rowsFor(r: Receipt): Row[] {
  return [
    { kind: "title", left: r.merchant.toUpperCase() },
    { kind: "center", left: r.address },
    { kind: "center", left: r.stamp },
    { kind: "divider" },
    ...r.lines.map((l) => ({ kind: "line" as const, left: l.item, right: amount(l.kobo) })),
    { kind: "divider" },
    { kind: "total", left: "TOTAL", right: amount(total(r)) },
  ];
}

const rowLength = (row: Row) =>
  row.kind === "divider" ? 1 : row.left.length + ("right" in row ? row.right.length : 0);

const CHAR_MS = 24;
const HOLD_MS = 3200;
const FADE_MS = 450;

type Phase = "typing" | "done" | "leaving";

/** Right-hand panel on sign-in: a receipt types itself out, then appears as extracted data. */
export function ProductPreview() {
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState(0);
  const [phase, setPhase] = useState<Phase>("typing");
  const [reducedMotion, setReducedMotion] = useState(false);

  const receipt = RECEIPTS[index];
  const rows = rowsFor(receipt);
  const totalChars = rows.reduce((s, r) => s + rowLength(r), 0);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Typing → done (hold) → leaving (fade) → next receipt
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    if (phase === "typing") {
      if (reducedMotion) {
        setTyped(totalChars);
        setPhase("done");
      } else if (typed < totalChars) {
        t = setTimeout(() => setTyped((n) => n + 1), CHAR_MS);
      } else {
        t = setTimeout(() => setPhase("done"), 350);
      }
    } else if (phase === "done") {
      t = setTimeout(() => setPhase("leaving"), reducedMotion ? HOLD_MS * 2 : HOLD_MS);
    } else {
      t = setTimeout(() => {
        setIndex((i) => (i + 1) % RECEIPTS.length);
        setTyped(0);
        setPhase("typing");
      }, FADE_MS);
    }
    return () => clearTimeout(t);
  }, [phase, typed, totalChars, reducedMotion]);

  const done = phase !== "typing";
  const visible = phase !== "leaving";

  // Spread `typed` characters across rows, left to right, top to bottom.
  let remaining = typed;
  let caretPlaced = false;
  const rendered = rows.map((row, i) => {
    if (row.kind === "divider") {
      const show = remaining > 0;
      remaining = Math.max(0, remaining - 1);
      return (
        <div
          key={i}
          className={`my-2 border-t border-dashed border-line-strong transition-opacity duration-150 ${show ? "opacity-100" : "opacity-0"}`}
        />
      );
    }

    const leftShown = Math.min(remaining, row.left.length);
    remaining -= leftShown;
    const right = "right" in row ? row.right : "";
    const rightShown = Math.min(remaining, right.length);
    remaining -= rightShown;

    const rowDone = leftShown === row.left.length && rightShown === right.length;
    const caretHere = !caretPlaced && !rowDone && phase === "typing";
    if (caretHere) caretPlaced = true;
    const caretInLeft = caretHere && leftShown < row.left.length;

    const caret = <span className="ml-px inline-block h-[1.05em] w-[0.55em] translate-y-[0.15em] bg-primary-60/80 animate-pulse" />;
    const text = (full: string, shown: number, withCaret: boolean) => (
      <>
        {full.slice(0, shown)}
        {withCaret && caret}
        <span className="invisible">{full.slice(shown)}</span>
      </>
    );

    if (row.kind === "title" || row.kind === "center") {
      return (
        <p
          key={i}
          className={`whitespace-pre text-center ${row.kind === "title" ? "text-[11px] font-semibold tracking-wide text-ink" : ""} ${i === 2 ? "mt-2" : ""}`}
        >
          {text(row.left, leftShown, caretHere)}
        </p>
      );
    }

    return (
      <div key={i} className={`flex justify-between gap-3 whitespace-pre ${row.kind === "total" ? "font-semibold text-ink" : ""}`}>
        <span className="truncate">{text(row.left, leftShown, caretInLeft)}</span>
        <span className="tabular">{text(right, rightShown, caretHere && !caretInLeft)}</span>
      </div>
    );
  });

  const fields: [string, string][] = [
    ["Merchant", receipt.merchant],
    ["Date", receipt.date],
    ["Category", receipt.category],
    ["Line items", String(receipt.lines.length)],
  ];

  return (
    <aside
      aria-hidden="true"
      className="flex h-full min-h-[560px] flex-col justify-center overflow-hidden rounded-[40px] bg-primary-10 px-10 xl:px-16"
    >
      <div className="mx-auto w-full max-w-[440px]">
        <div className="relative h-[310px]">
          {/* The raw receipt, typing itself out */}
          <div
            className={`animate-float-a absolute left-0 top-2 w-[230px] -rotate-[4deg] rounded-t-md bg-surface px-5 pb-8 pt-5 font-mono text-[10.5px] leading-[1.7] text-ink-2
              shadow-[0_1px_2px_rgb(10_32_73/0.06),0_14px_32px_-12px_rgb(10_32_73/0.22)]
              transition-[opacity,translate] ease-out ${visible ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"}`}
            style={{ transitionDuration: `${FADE_MS}ms` }}
          >
            {rendered}
            {/* torn edge */}
            <svg className="absolute inset-x-0 -bottom-[7px] h-2 w-full" preserveAspectRatio="none" viewBox="0 0 120 8">
              <path d="M0 0h120v1L114 7l-6-6-6 6-6-6-6 6-6-6-6 6-6-6-6 6-6-6-6 6-6-6-6 6-6-6-6 6-6-6-6 6-6-6-6 6-6-6L0 1Z" fill="var(--surface)" />
            </svg>
          </div>

          {/* The structured result, filling in once the receipt is read */}
          <div className="animate-float-b absolute right-0 top-16 w-[250px] rounded-2xl bg-surface p-4 shadow-[0_1px_2px_rgb(10_32_73/0.05),0_20px_40px_-16px_rgb(10_32_73/0.28)]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3">Extracted</span>
              {done ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success">
                  <span className="size-1.5 rounded-full bg-success" />
                  Done
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-10 px-2 py-0.5 text-[11px] font-medium text-primary-70">
                  <span className="size-1.5 animate-pulse rounded-full bg-primary-60" />
                  Reading…
                </span>
              )}
            </div>
            <dl className="mt-3 space-y-2 text-[13px]">
              {fields.map(([k, v], i) => (
                <div key={k} className="flex h-5 items-center justify-between gap-4">
                  <dt className="text-ink-3">{k}</dt>
                  {done ? (
                    <dd
                      className={`animate-fade-up truncate text-ink transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
                      style={{ animationDelay: `${i * 70}ms` }}
                    >
                      {v}
                    </dd>
                  ) : (
                    <dd className="h-2.5 w-20 rounded-full bg-ink/[0.06]" />
                  )}
                </div>
              ))}
            </dl>
            <div className="mt-3 flex h-9 items-end justify-between border-t border-line pt-3">
              <span className="text-[13px] text-ink-3">Total</span>
              {done ? (
                <span
                  className={`animate-fade-up tabular text-lg font-semibold leading-none tracking-heading text-ink transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
                  style={{ animationDelay: "300ms" }}
                >
                  {formatNaira(total(receipt))}
                </span>
              ) : (
                <span className="mb-1 h-3 w-24 rounded-full bg-ink/[0.06]" />
              )}
            </div>
          </div>
        </div>

        <h2 className="mt-8 max-w-[420px] text-balance text-[28px] font-semibold leading-[1.2] text-primary-100">
          Upload your receipts and get every one read, totalled and summarised in naira.
        </h2>
      </div>
    </aside>
  );
}
