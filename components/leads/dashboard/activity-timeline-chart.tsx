import { BrandLineChart, ChartLegend, type LineChartSeries } from "@/components/brand/dashboard/line-chart";
import { metricColors } from "@/components/ui/metric-colors";
import type { ActivityTimelinePoint } from "@/lib/leads/queries";

const series: LineChartSeries[] = [
  { key: "won", label: "Cierres", color: metricColors.gold, area: true },
  { key: "contacted", label: "Contactos", color: "var(--color-lm-smoke-5)", dashed: true },
];

export function ActivityTimelineChart({ points }: { points: ActivityTimelinePoint[] }) {
  return (
    <div className="grid min-w-0 gap-3">
      <ChartLegend series={series} />
      <BrandLineChart points={points.map(({ day, won, contacted }) => ({ day, won, contacted }))} series={series}
        minPointsMessage="Sin suficientes datos en este período." />
    </div>
  );
}
