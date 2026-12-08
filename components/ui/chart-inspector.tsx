"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

export type ChartReading = { label: string; value: string; color?: string };
export type ChartSample = { label: string; readings: ChartReading[] };

export function describeSample(sample: ChartSample | undefined) {
  return sample ? [sample.label, ...sample.readings.map(({ label, value }) => `${label}: ${value}`)].join(". ") : undefined;
}

export function useChartInspector(count: number, centered = false, padding = 0) {
  const [selected, setSelected] = useState<number | null>(null);
  const frame = useRef(0);
  const last = Math.max(0, count - 1);
  const index = selected === null ? null : Math.min(last, selected);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function clear() {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    setSelected(null);
  }

  function point(event: PointerEvent<HTMLElement>) {
    const { clientX, currentTarget } = event;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const rect = currentTarget.getBoundingClientRect();
      const fraction = (clientX - rect.left - padding) / Math.max(1, rect.width - padding * 2);
      const next = centered ? Math.floor(fraction * count) : Math.round(fraction * last);
      setSelected(Math.max(0, Math.min(last, next)));
    });
  }

  function key(event: KeyboardEvent<HTMLElement>) {
    const current = index ?? last;
    let next: number;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowDown": next = current - 1; break;
      case "ArrowRight":
      case "ArrowUp": next = current + 1; break;
      case "Home": next = 0; break;
      case "End": next = last; break;
      case "Escape": clear(); return;
      default: return;
    }
    event.preventDefault();
    cancelAnimationFrame(frame.current);
    setSelected(Math.min(last, Math.max(0, next)));
  }

  return {
    index,
    props: {
      tabIndex: 0,
      role: "slider",
      "aria-valuemin": 1,
      "aria-valuemax": count,
      "aria-valuenow": (index ?? last) + 1,
      onKeyDown: key,
      onFocus: () => setSelected((value) => value ?? last),
      onBlur: clear,
      onPointerEnter: (event: PointerEvent<HTMLElement>) => { if (event.pointerType !== "touch") point(event); },
      onPointerMove: point,
      onPointerDown: point,
      onPointerCancel: clear,
      onPointerLeave: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType !== "touch") clear();
      },
    },
  };
}

export function ChartTooltip({ sample, position }: { sample: ChartSample; position: number }) {
  return (
    <div aria-hidden className="lm-chart-tooltip lm-shadow-pop pointer-events-none absolute top-1 z-10 rounded-lm-md border border-lm-line-strong bg-lm-raised px-3 py-2.5 text-xs"
      style={{ "--chart-position": `${position}%` } as CSSProperties}>
      <p className="mb-1.5 font-semibold wrap-anywhere text-lm-ink">{sample.label}</p>
      <dl className="grid gap-1">
        {sample.readings.map(({ label, value, color }) => (
          <div key={label} className="flex justify-between gap-2">
            <dt className="inline-flex min-w-0 items-center gap-1.5 wrap-anywhere text-lm-ink-2">
              {color ? <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} /> : null}
              {label}
            </dt>
            <dd className="text-right font-mono tabular-nums text-lm-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
