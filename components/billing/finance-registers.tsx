import Link from "next/link";
import { BillingEditor } from "@/components/billing/billing-editor";
import { ExpenseEditor } from "@/components/billing/expense-editor";
import { PaymentEditor } from "@/components/billing/payment-editor";
import { ButtonLink } from "@/components/ui/button";
import { Tag } from "@/components/ui/card";
import { Kpi, KpiRow } from "@/components/ui/kpi-row";
import { Table, Td, TdSub, Th, Tr } from "@/components/ui/table";
import { expenseCategories, type FinanceExpense } from "@/lib/billing/finance";
import { billingStatuses, formatBillingAmount, formatBillingDate, getBillingAmounts, type BillingEntry } from "@/lib/billing/model";
import type { ProjectOption } from "@/lib/crm/model";

const emptyClass = "rounded-lm-md border border-dashed border-lm-line p-4 text-sm text-lm-ink-2";
const linkClass = "underline decoration-lm-line-strong underline-offset-3 hover:decoration-current focus-visible:lm-focus";
const dateLabel = (date: string | null) => date ? "Vence " + formatBillingDate(date) : "Sin vencimiento";

export function BillingRegister({ entries, currenciesEntries, clients, projects, today, currency }: {
  entries: BillingEntry[];
  currenciesEntries: BillingEntry[];
  clients: { id: string; name: string }[];
  projects: ProjectOption[];
  today: string;
  currency: BillingEntry["currency"];
}) {
  const clientNames = new Map(clients.map(({ id, name }) => [id, name]));
  const projectNames = new Map(projects.map(({ id, label }) => [id, label]));
  const totals = { agreed: 0, collected: 0, outstanding: 0, overdue: 0 };
  for (const entry of currenciesEntries) {
    if (entry.voided) continue;
    const { agreed, collected, outstanding, status } = getBillingAmounts(entry, today);
    totals.agreed += agreed;
    totals.collected += collected;
    totals.outstanding += outstanding;
    if (status === "overdue") totals.overdue += outstanding;
  }
  const money = (amount: number) => formatBillingAmount(amount, currency);
  return (
    <>
      <section aria-label={"Totales de acuerdos en " + currency}>
        <KpiRow>
          <Kpi label="Acordado total" value={money(totals.agreed)} />
          <Kpi label="Cobrado acumulado" value={money(totals.collected)} />
          <Kpi label="Pendiente total" signal mark value={money(totals.outstanding)} />
          <Kpi label="Saldo vencido" value={money(totals.overdue)} />
        </KpiRow>
      </section>
      {!clients.length ? (
        <div className={emptyClass + " grid justify-items-start gap-3"}>
          <p>Creá un cliente para registrar su primer acuerdo.</p>
          <ButtonLink href="/leads/clientes" className="min-h-11">Ir a Clientes</ButtonLink>
        </div>
      ) : null}
      {!entries.length && <p className={emptyClass}>No hay acuerdos para los filtros seleccionados.</p>}
      {entries.length > 0 && (
        <Table label="Acuerdos y cobros">
          <thead>
            <tr>
              <Th scope="col">Acuerdo</Th>
              <Th scope="col" className="hidden md:table-cell">Fechas</Th>
              <Th scope="col" className="hidden md:table-cell">Estado</Th>
              <Th scope="col" align="right" className="hidden xl:table-cell">Acordado</Th>
              <Th scope="col" align="right" className="hidden xl:table-cell">Cobrado</Th>
              <Th scope="col" align="right">Pendiente</Th>
              <Th scope="col"><span className="sr-only">Acciones</span></Th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const { agreed, collected, outstanding, status } = getBillingAmounts(entry, today);
              return (
                <Tr key={entry.id} id={`cobro-${entry.id}`} className="scroll-mt-20 target:bg-lm-signal-soft">
                  <Td className="min-w-24 wrap-anywhere">
                    <span className="font-medium">{entry.title}</span>
                    <TdSub>
                      <Link href={"/leads/clientes/" + entry.client_id} className={linkClass}>{clientNames.get(entry.client_id) ?? "Cliente"}</Link>
                      {entry.project_id && <> · <Link href={"/leads/proyectos/" + entry.project_id} className={linkClass}>{projectNames.get(entry.project_id) ?? "Proyecto"}</Link></>}
                    </TdSub>
                    <div className="mt-1 text-xs text-lm-ink-2 md:hidden">
                      {billingStatuses[status]} · {dateLabel(entry.due_on)}
                    </div>
                    <details className="mt-1 text-xs text-lm-ink-2">
                      <summary className="w-fit cursor-pointer py-1 focus-visible:lm-focus">Ítems y cobros</summary>
                      <p className="py-1 xl:hidden">Acordado {money(agreed)} · Cobrado {money(collected)}</p>
                      <ul className="grid gap-1 py-1">
                        {entry.items.map(({ detail, amount_minor }, index) => <li key={"item-" + index}>{detail} · {money(amount_minor)}</li>)}
                        {entry.payments.map(({ paid_on, amount_minor }, index) => <li key={"payment-" + index}>Cobro {formatBillingDate(paid_on)} · {money(amount_minor)}</li>)}
                      </ul>
                    </details>
                  </Td>
                  <Td className="hidden whitespace-nowrap md:table-cell">
                    {formatBillingDate(entry.agreed_on)}<TdSub>{dateLabel(entry.due_on)}</TdSub>
                  </Td>
                  <Td className="hidden md:table-cell">
                    <Tag className={status === "overdue" ? "border-lm-danger-soft text-lm-danger" : undefined}>{billingStatuses[status]}</Tag>
                  </Td>
                  <Td numeric className="hidden whitespace-nowrap xl:table-cell">{money(agreed)}</Td>
                  <Td numeric className="hidden whitespace-nowrap xl:table-cell">{money(collected)}</Td>
                  <Td numeric className="whitespace-nowrap">{money(outstanding)}</Td>
                  <Td>
                    <div className="flex flex-col items-end justify-end gap-1.5 sm:flex-row sm:items-center">
                      {outstanding > 0 && entry.payments.length < 50 && (
                        <PaymentEditor id={entry.id} version={entry.version} title={entry.title}
                          currency={entry.currency} outstanding={outstanding} today={today} />
                      )}
                      <BillingEditor entry={entry} clients={clients} projects={projects} today={today} />
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </>
  );
}

export function ExpenseRegister({ expenses, today }: { expenses: FinanceExpense[]; today: string }) {
  if (!expenses.length) return <p className={emptyClass}>No hay gastos para los filtros seleccionados.</p>;

  return (
    <Table label="Gastos registrados">
      <thead>
        <tr>
          <Th scope="col">Concepto</Th>
          <Th scope="col" className="hidden sm:table-cell">Categoría</Th>
          <Th scope="col" className="hidden md:table-cell">Fecha de pago</Th>
          <Th scope="col" align="right">Importe</Th>
          <Th scope="col"><span className="sr-only">Acción</span></Th>
        </tr>
      </thead>
      <tbody>
        {expenses.map((expense) => (
          <Tr key={expense.id}>
            <Td className="min-w-24 wrap-anywhere">
              <span className="font-medium">{expense.title}</span>
              <span className="mt-0.5 block text-xs text-lm-ink-3 sm:hidden">{expenseCategories[expense.category]}</span>
              <span className="mt-0.5 block text-xs text-lm-ink-3 md:hidden">{formatBillingDate(expense.spent_on)}</span>
              {expense.voided && <TdSub>Anulado</TdSub>}
            </Td>
            <Td className="hidden sm:table-cell">{expenseCategories[expense.category]}</Td>
            <Td className="hidden whitespace-nowrap md:table-cell">{formatBillingDate(expense.spent_on)}</Td>
            <Td numeric className="whitespace-nowrap">{formatBillingAmount(expense.amount_minor, expense.currency)}</Td>
            <Td className="text-right"><ExpenseEditor expense={expense} currency={expense.currency} today={today} /></Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}
