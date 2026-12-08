"use client";

import { useId } from "react";

import { ChartTooltip, describeSample, useChartInspector, type ChartSample } from "@/components/ui/chart-inspector";
import { cn } from "@/lib/utils";

type BarGroup = {
  label: string;
  shortLabel?: string;
  values: (number | null)[];
  sample: ChartSample;
};

type BarSeries = { label: string; color: string };

export function MetricBars({ label, groups, series, compact = false }: {
  label: string;
  groups: BarGroup[];
  series: BarSeries[];
  compact?: boolean;
}) {
  const hintId = useId();
  const { index, props } = useChartInspector(groups.length, true);
  const active = index === null ? null : groups[index];
  const peak = Math.max(1, ...groups.flatMap(({ values }) => values.map((value) => value ?? 0)));

  if (!groups.length) return null;

  return (
    <div className="grid min-w-0 gap-2.5">
      <p id={hintId} className="sr-only">Usá las flechas para recorrer los datos. Inicio y Fin van al primer y último valor.</p>
      <div
        {...props}
        aria-label={label}
        aria-describedby={hintId}
        aria-valuetext={describeSample((active ?? groups.at(-1))?.sample)}
        className="relative min-w-0 touch-pan-y cursor-crosshair rounded-lm-md focus-visible:lm-focus"
      >
        <div
          aria-hidden
          className={cn("grid min-w-0 bg-[repeating-linear-gradient(to_top,var(--color-lm-line)_0_1px,transparent_1px_25%)]", compact ? "h-24" : "h-36")}
          style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}
        >
          {groups.map(({ label: group, values }, groupIndex) => (
            <div key={group} data-chart-active={index === groupIndex || undefined}
              className={cn("flex min-w-0 items-end justify-center gap-0.5 px-1 sm:gap-1", index === groupIndex && "bg-lm-signal-soft ring-1 ring-inset ring-lm-signal/25")}>
              {values.map((value, seriesIndex) => value != null ? (
                <span key={series[seriesIndex].label} className="w-full max-w-7 rounded-t-[3px]"
                  style={{ background: series[seriesIndex].color, height: `${100 * value / peak}%`, opacity: index === null || index === groupIndex ? 1 : 0.42 }} />
              ) : null)}
            </div>
          ))}
        </div>
        <div aria-hidden className="grid gap-0.5 pt-2 text-center text-[10px] leading-tight text-lm-ink-2"
          style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}>
          {groups.map(({ label: group, shortLabel, sample }) => (
            <span key={group} className="min-w-0 wrap-anywhere">
              {shortLabel ?? group}
              {series.length === 1 ? <span className="mt-0.5 block font-mono tabular-nums text-lm-ink">{sample.readings[0]?.value}</span> : null}
            </span>
          ))}
        </div>
        {active && index !== null ? <ChartTooltip sample={active.sample} position={(index + 0.5) / groups.length * 100} /> : null}
      </div>
      {series.length > 1 ? (
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-lm-ink-2">
          {series.map(({ label: name, color }) => (
            <li key={name} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2 rounded-sm" style={{ background: color }} />{name}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
