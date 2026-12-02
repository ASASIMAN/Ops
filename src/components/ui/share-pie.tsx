"use client";

import { useState } from "react";

/**
 * Part-to-whole donut. Identity never rides on colour alone: every slice
 * is named in the legend with its figures, the hovered (or focused) slice's
 * name and figures show in the centre, and slices are separated by a 2px
 * surface gap. Slices go clockwise from 12 o'clock in the order given -
 * pass them in the palette's validated slot order so neighbours stay
 * distinguishable for colour-blind readers.
 */

export interface PieSlice {
  key: string;
  label: string;
  value: number;
  /** e.g. "2,074 visits" */
  valueText: string;
  /** e.g. "38.4%" */
  shareText: string;
  color: string;
}

const R = 96;
const R_IN = 60;
const C = 100;

function arc(start: number, end: number): string {
  // Angles in turns (0-1) from 12 o'clock, clockwise.
  const pt = (t: number, r: number) => {
    const a = 2 * Math.PI * t - Math.PI / 2;
    return `${(C + r * Math.cos(a)).toFixed(3)} ${(C + r * Math.sin(a)).toFixed(3)}`;
  };
  if (end - start >= 0.9999) {
    // A full ring can't be one arc: two halves.
    return `M ${pt(0, R)} A ${R} ${R} 0 1 1 ${pt(0.5, R)} A ${R} ${R} 0 1 1 ${pt(0, R)} M ${pt(0, R_IN)} A ${R_IN} ${R_IN} 0 1 0 ${pt(0.5, R_IN)} A ${R_IN} ${R_IN} 0 1 0 ${pt(0, R_IN)} Z`;
  }
  const large = end - start > 0.5 ? 1 : 0;
  return `M ${pt(start, R)} A ${R} ${R} 0 ${large} 1 ${pt(end, R)} L ${pt(end, R_IN)} A ${R_IN} ${R_IN} 0 ${large} 0 ${pt(start, R_IN)} Z`;
}

export function SharePie({
  slices,
  totalLabel,
  totalText,
  ariaLabel,
}: {
  slices: PieSlice[];
  /** Shown in the centre when nothing is hovered, e.g. "visits". */
  totalLabel: string;
  totalText: string;
  ariaLabel: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const total = slices.reduce((a, s) => a + s.value, 0);
  const arcs = slices.reduce<(PieSlice & { start: number; end: number })[]>((acc, s) => {
    const start = acc.length ? acc[acc.length - 1].end : 0;
    acc.push({ ...s, start, end: start + (total ? s.value / total : 0) });
    return acc;
  }, []);
  const hovered = arcs.find((a) => a.key === active) ?? null;

  return (
    <div className="flex flex-wrap items-center gap-8" onPointerLeave={() => setActive(null)}>
      <div className="relative h-52 w-52 shrink-0">
        <svg viewBox="0 0 200 200" className="h-full w-full" role="img" aria-label={ariaLabel}>
          {arcs.map((a) =>
            a.end > a.start ? (
              <path
                key={a.key}
                d={arc(a.start, a.end)}
                fill={a.color}
                stroke="var(--as-surface)"
                strokeWidth={2}
                strokeLinejoin="round"
                opacity={hovered && hovered.key !== a.key ? 0.35 : 1}
                onPointerEnter={() => setActive(a.key)}
                onPointerDown={() => setActive(a.key)}
                style={{ cursor: "default", transition: "opacity 120ms" }}
              >
                <title>{`${a.label}: ${a.valueText} (${a.shareText})`}</title>
              </path>
            ) : null,
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-12 text-center">
          {hovered ? (
            <>
              <span className="text-xs leading-tight text-muted">{hovered.label}</span>
              <span className="mt-1 text-xl font-semibold tabular-nums">{hovered.shareText}</span>
              <span className="text-xs tabular-nums text-muted">{hovered.valueText}</span>
            </>
          ) : (
            <>
              <span className="text-xl font-semibold tabular-nums">{totalText}</span>
              <span className="text-xs text-muted">{totalLabel}</span>
            </>
          )}
        </div>
      </div>
      <ul className="min-w-[14rem] flex-1 space-y-1.5 text-sm">
        {arcs.map((a) => (
          <li key={a.key}>
            <button
              type="button"
              className={`flex w-full items-center gap-2 text-left ${hovered && hovered.key !== a.key ? "opacity-50" : ""}`}
              onPointerEnter={() => setActive(a.key)}
              onFocus={() => setActive(a.key)}
              onBlur={() => setActive(null)}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: a.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{a.label}</span>
              <span className="shrink-0 tabular-nums">{a.shareText}</span>
              <span className="w-24 shrink-0 text-right text-xs tabular-nums text-muted">{a.valueText}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
