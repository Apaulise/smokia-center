import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, EmptyValue, Meter } from "@/components/ui/card";
import { Kpi, KpiRow } from "@/components/ui/kpi-row";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { getReceivableAging, recentFinanceMonths, summarizeFinanceMonth, type FinanceExpense } from "@/lib/billing/finance";
import { formatBillingAmount, formatBillingDate, summarizeBilling, type BillingCurrency, type BillingEntry } from "@/lib/billing/model";

const monthFormat = new Intl.DateTimeFormat("es-AR", { month: "short", year: "numeric", timeZone: "UTC" });

function ReportHeader({ title, description, id }: { title: string; description: string; id: string }) {
  return (
    <div className="border-b border-lm-line px-4 py-4 sm:px-5">
      <h2 id={id} className="text-[15px] font-semibold text-lm-ink">{title}</h2>
      <p className="mt-1 text-[13px] text-lm-ink-2">{description}</p>
    </div>
  );
}

function TrendAmount({ amount, peak, tone, currency }: {
  amount: number | null;
  peak: number;
  tone: "neutral" | "signal";
  currency: BillingCurrency;
}) {
  return amount === null ? <EmptyValue /> : (
    <div className="grid gap-1.5">
      {formatBillingAmount(amount, currency)}
      <span aria-hidden="true">
        <Meter percent={amount * 100 / peak} tone={tone} />
      </span>
    </div>
  );
}

export function FinanceReports({ entries, expenses, billingReady, expensesReady, currency, month, today, overdueHref }: {
  entries: BillingEntry[];
  expenses: FinanceExpense[];
  billingReady: boolean;
  expensesReady: boolean;
  currency: BillingCurrency;
  month: string;
  today: string;
  overdueHref: string;
}) {
  const history = recentFinanceMonths(month).map((period) => ({
    period, ...summarizeFinanceMonth(entries, expenses, period, currency),
  })).reverse();
  const current = history[0];
  const peak = Math.max(1, ...history.map(({ collected, spent }) => Math.max(collected, spent)));
  const aging = getReceivableAging(entries, currency, today);
  const total = summarizeBilling(entries, today).find((value) => value.currency === currency);
  const showOverdue = aging.slice(2).some(({ count }) => count > 0);
  const money = (amount: number) => formatBillingAmount(amount, currency);

  return (
    <>
      <section aria-label={"Totales en " + currency}>
        <KpiRow>
          <Kpi label="Cobros del mes" value={billingReady ? money(current.collected) : <EmptyValue />} />
          <Kpi label="Gastos del mes" value={expensesReady ? money(current.spent) : <EmptyValue />} />
          <Kpi label="Neto del mes" signal mark value={billingReady && expensesReady ? money(current.net) : <EmptyValue />} />
          <Kpi label="Pendiente actual" value={billingReady ? money(total?.outstanding ?? 0) : <EmptyValue />} />
        </KpiRow>
      </section>

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Card className="min-w-0" aria-labelledby="finanzas-evolucion">
          <ReportHeader id="finanzas-evolucion" title="Flujo de caja mensual" description="Cobros recibidos y gastos pagados por fecha de movimiento." />
          <Table label={"Flujo mensual en " + currency} className="[&_td]:border-lm-line [&_th]:normal-case">
            <thead>
              <tr>
                <Th scope="col">Mes</Th>
                <Th scope="col" align="right">Cobros</Th>
                <Th scope="col" align="right">Gastos</Th>
                <Th scope="col" align="right">Neto</Th>
              </tr>
            </thead>
            <tbody>
              {history.map(({ period, collected, spent, net }) => (
                <Tr key={period}>
                  <Th scope="row" className="whitespace-nowrap">{monthFormat.format(new Date(period + "-01T00:00:00Z"))}</Th>
                  <Td numeric className="whitespace-nowrap">
                    <TrendAmount amount={billingReady ? collected : null} peak={peak} tone="signal" currency={currency} />
                  </Td>
                  <Td numeric className="whitespace-nowrap">
                    <TrendAmount amount={expensesReady ? spent : null} peak={peak} tone="neutral" currency={currency} />
                  </Td>
                  <Td numeric className={net < 0 ? "whitespace-nowrap text-lm-danger" : "whitespace-nowrap"}>
                    {billingReady && expensesReady ? money(net) : <EmptyValue />}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>

        <Card className="min-w-0" aria-labelledby="finanzas-cartera">
          <ReportHeader id="finanzas-cartera" title="Antigüedad de saldos" description={"Pendientes al " + formatBillingDate(today)} />
          {!billingReady && (
            <CardBody className="text-sm text-lm-ink-2">La cartera requiere la migración de acuerdos y cobros.</CardBody>
          )}
          {billingReady && (
            <>
              <dl className="divide-y divide-lm-line px-4 sm:px-5">
                {aging.map(({ label, count, amount }) => (
                  <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5 text-sm">
                    <dt className="text-lm-ink-2">
                      {label} <span className="text-xs text-lm-ink-3">· {count} {count === 1 ? "acuerdo" : "acuerdos"}</span>
                    </dt>
                    <dd className="font-mono text-lm-ink tabular-nums">{money(amount)}</dd>
                  </div>
                ))}
              </dl>
              {showOverdue && (
                <div className="border-t border-lm-line px-4 py-3 sm:px-5">
                  <ButtonLink href={overdueHref} className="min-h-11 sm:min-h-8">Ver acuerdos vencidos</ButtonLink>
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </>
  );
}
