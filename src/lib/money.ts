const ngn = new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  minimumFractionDigits: 2,
});

/** Amounts are stored in kobo (integer) to avoid float drift. */
export function formatNaira(kobo: number): string {
  return ngn.format(kobo / 100);
}
