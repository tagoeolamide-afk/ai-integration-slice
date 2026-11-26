"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { config } from "@config";
import type { BatchView } from "@/lib/batch-types";

const POLL_MS = config.ui.pollMs;

export const isSettled = (view: BatchView) =>
  view.receipts.length > 0 && view.receipts.every((r) => r.status === "done" || r.status === "failed");

/**
 * Live view of one batch. Polls GET /api/batches/:id every 2s until every receipt has finished,
 * then stops. Shared by the processing screen and the preview card on the upload screen.
 *
 * `initial` is what to show before the first answer: server-rendered data on the batch page,
 * or a placeholder built from the uploaded file names on the upload screen. With `immediate`,
 * the first check runs straight away instead of after one interval.
 */
export function useBatchPoll(batchId: string, initial: BatchView, { immediate = false } = {}) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [lastPoll, setLastPoll] = useState(() => Date.now());
  const [pollError, setPollError] = useState(false);
  const settled = isSettled(view);

  useEffect(() => {
    if (settled) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/batches/${batchId}`, { cache: "no-store" });
        if (res.status === 401) return router.replace("/sign-in");
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as BatchView;
        if (stopped) return;
        setView(data);
        setLastPoll(Date.now());
        setPollError(false);
      } catch {
        if (!stopped) setPollError(true);
      }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, immediate ? 0 : POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [settled, batchId, router, immediate]);

  /** Fetch now, e.g. right after "Try again", so the screen shows the re-queued receipts at once (polling then resumes). */
  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/batches/${batchId}`, { cache: "no-store" });
      if (res.ok) {
        setView((await res.json()) as BatchView);
        setLastPoll(Date.now());
      }
    } catch {
      // the regular poll will catch up
    }
  }, [batchId]);

  return { view, settled, lastPoll, pollError, refresh };
}
