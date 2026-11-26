"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";

/**
 * Smoothly animates its own height when `viewKey` changes (e.g. empty → list).
 * Between switches the height is `auto`, so content that animates its own size
 * (rows collapsing) drives the layout directly with no lag.
 */
export function AnimatedHeight({
  viewKey,
  duration = 300,
  children,
}: {
  viewKey: string;
  duration?: number;
  children: ReactNode;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const lastHeight = useRef(0);
  const animating = useRef(false);
  const reduce = useReducedMotion();

  // Remember the settled height of whatever is showing
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    lastHeight.current = el.offsetHeight;
    const ro = new ResizeObserver(() => {
      if (!animating.current) lastHeight.current = el.offsetHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // On view switch: pin the old height, then ease to the new one
  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const from = lastHeight.current;
    const to = i.offsetHeight;
    if (reduce || !from || from === to) {
      lastHeight.current = to;
      return;
    }
    animating.current = true;
    o.style.overflow = "hidden";
    o.style.height = `${from}px`;
    void o.offsetHeight; // commit the start height before transitioning
    o.style.transition = `height ${duration}ms ${EASE_OUT}`;
    o.style.height = `${to}px`;
    const t = setTimeout(() => {
      o.style.height = "";
      o.style.transition = "";
      o.style.overflow = "";
      animating.current = false;
      lastHeight.current = i.offsetHeight;
    }, duration + 20);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a view switch should animate
  }, [viewKey]);

  return (
    <div ref={outer}>
      <div ref={inner}>{children}</div>
    </div>
  );
}
