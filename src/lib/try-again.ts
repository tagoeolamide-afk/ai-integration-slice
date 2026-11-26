/**
 * "Try again" for receipts that failed on our side: POST /api/batches/:id/retry.
 * Returns null on success, or a plain-language message to show (rate limit, already summarised, offline).
 */
export async function tryAgain(batchId: string, receiptIds?: string[]): Promise<string | null> {
  try {
    const res = await fetch(`/api/batches/${batchId}/retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(receiptIds ? { receiptIds } : {}),
    });
    if (res.ok) return null;
    if (res.status === 401) {
      window.location.assign("/sign-in");
      return null;
    }
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    return body?.error?.message ?? "Couldn’t start again. Try once more in a moment.";
  } catch {
    return "Couldn’t reach the server. Check your connection and try again.";
  }
}
