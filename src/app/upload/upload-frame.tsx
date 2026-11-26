"use client";

import { useLayoutEffect, useRef, useState, type ReactNode, type HTMLAttributes } from "react";

const STROKE = 1.5;
const DASH = 14;
const GAP = 12;
const RADIUS = 28;

type Tone = "idle" | "active";

interface UploadFrameProps extends HTMLAttributes<HTMLDivElement> {
  /** idle = grey dashed (empty). active = blue (files dragged in / added / uploading / done). */
  tone: Tone;
  /** Fraction of the border drawn solid, 0–1. Each file owns an equal segment. */
  solid: number;
  /** Dashes travel around the border while an upload is running. */
  marching: boolean;
  children: ReactNode;
}

/**
 * Two-layer upload frame: white outer frame with a drawn stroke, tinted inner panel.
 * The stroke is an SVG rounded rect so it can be dashed, animated and partially solid.
 */
export function UploadFrame({ tone, solid, marching, children, className = "", ...rest }: UploadFrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Measure the border box (contentRect would exclude the frame's padding and shrink the stroke)
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const inset = STROKE / 2;
  const w = Math.max(0, size.w - STROKE);
  const h = Math.max(0, size.h - STROKE);
  const r = Math.min(RADIUS - inset, w / 2, h / 2);
  // Perimeter of a rounded rect
  const perimeter = 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(1, solid)) * perimeter;

  const color = tone === "active" ? "var(--primary-60)" : "var(--line-strong)";

  return (
    <div ref={ref} className={`relative rounded-[28px] bg-surface ${className}`} {...rest}>
      {size.w > 0 && (
        <svg
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
        >
          {/* Dashed base — marches while uploading */}
          <rect
            x={inset}
            y={inset}
            width={w}
            height={h}
            rx={r}
            fill="none"
            stroke={color}
            strokeWidth={STROKE}
            strokeDasharray={`${DASH} ${GAP}`}
            className={`transition-[stroke] duration-200 ${marching ? "animate-march" : ""}`}
            style={{ ["--march" as string]: `${-(DASH + GAP)}px` }}
          />
          {/* Solid overlay — grows one segment per finished file */}
          <rect
            x={inset}
            y={inset}
            width={w}
            height={h}
            rx={r}
            fill="none"
            stroke="var(--primary-60)"
            strokeWidth={STROKE}
            strokeDasharray={`${filled} ${perimeter}`}
            className="transition-[stroke-dasharray] duration-500 ease-out"
            style={{ opacity: filled > 0 ? 1 : 0 }}
          />
        </svg>
      )}
      {children}
    </div>
  );
}
