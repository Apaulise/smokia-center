import { BillingEditor } from "@/components/billing/billing-editor";
import { ExpenseEditor } from "@/components/billing/expense-editor";
import { FinanceReports } from "@/components/billing/finance-reports";
import { BillingRegister, ExpenseRegister } from "@/components/billing/finance-registers";
import { actionSize, controlSize } from "@/components/leads/crm/styles";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { TabLink, Tabs } from "@/components/ui/tabs";
import { expenseCategories, expenseCategoryKeys, filterFinanceAgreements, financeAgreementFilters } from "@/lib/billing/finance";
import { billingToday, currencies, type BillingCurrency } from "@/lib/billing/model";
import { listBillingClients, listBillingEntries, listBillingExpenses } from "@/lib/billing/queries";
import { listProjectOptions } from "@/lib/crm/projects/queries";

export const metadata = { title: "Finanzas" };

const financeViews = { resumen: "Resumen", cobros: "Acuerdos y cobros", gastos: "Gastos" } as const;
type View = keyof typeof financeViews;
type AgreementFilter = keyof typeof financeAgreementFilters;
type ExpenseCategory = keyof typeof expenseCategories;
type Search = Record<string, string | string[] | undefined>;

function financeHref(vista: View, moneda: BillingCurrency, mes: string, estado?: AgreementFilter) {
  const filters = new URLSearchParams({ vista, moneda, mes });
  if (estado) filters.set("estado", estado);
  return "/facturacion?" + filters.toString();
}

function FinanceFilters({ view, month, currency, currentMonth, agreementFilter, expenseCategory, expenseStatus }: {
  view: View;
  month: string;
  currency: BillingCurrency;
  currentMonth: string;
  agreementFilter: AgreementFilter;
  expenseCategory: ExpenseCategory | "";
  expenseStatus: "all" | "active" | "voided";
}) {
  return (
    <form key={[view, currency, month, agreementFilter, expenseCategory, expenseStatus].join(":")}
      method="get" action="/facturacion" aria-label="Filtros de Finanzas" className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="vista" value={view} />
      {view === "cobros" && <input type="hidden" name="mes" value={month} />}
      <Field label="Moneda" htmlFor="finanzas-moneda" className="min-w-24">
        <Select id="finanzas-moneda" name="moneda" defaultValue={currency} className={controlSize}>
          {currencies.map((value) => <option key={value} value={value}>{value}</option>)}
        </Select>
      </Field>
      {view !== "cobros" && (
        <Field label="Mes" htmlFor="finanzas-mes">
          <Input id="finanzas-mes" name="mes" type="month" defaultValue={month} min="0001-01" max={currentMonth}
            pattern="[0-9]{4}-(0[1-9]|1[0-2])" required className={controlSize} />
        </Field>
      )}
      {view === "cobros" && (
        <Field label="Estado" htmlFor="finanzas-estado" className="min-w-32">
          <Select id="finanzas-estado" name="estado" defaultValue={agreementFilter} className={controlSize}>
            {Object.entries(financeAgreementFilters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
        </Field>
      )}
      {view === "gastos" && (
        <>
          <Field label="Categoría" htmlFor="finanzas-categoria" className="min-w-36 max-w-full">
            <Select id="finanzas-categoria" name="categoria" defaultValue={expenseCategory} className={controlSize}>
              <option value="">Todas</option>
              {expenseCategoryKeys.map((key) => <option key={key} value={key}>{expenseCategories[key]}</option>)}
            </Select>
          </Field>
          <Field label="Estado" htmlFor="finanzas-gasto-estado">
            <Select id="finanzas-gasto-estado" name="estado" defaultValue={expenseStatus} className={controlSize}>
              <option value="active">Vigentes</option>
              <option value="voided">Anulados</option>
              <option value="all">Todos</option>
            </Select>
          </Field>
        </>
      )}
      <Button type="submit" className={actionSize}>Aplicar</Button>
    </form>
  );
}

export default async function FacturacionPage({ searchParams }: { searchParams: Promise<Search> }) {
  const [search, billing, expenseLedger] = await Promise.all([
    searchParams, listBillingEntries(), listBillingExpenses(),
  ]);
  const view: View = search.vista === "cobros" || search.vista === "gastos" ? search.vista : "resumen";
  const [clients, projects] = view === "gastos" ? [[], []] : await Promise.all([listBillingClients(), listProjectOptions()]);
  const today = billingToday();
  const currentMonth = today.slice(0, 7);
  const month = typeof search.mes === "string" && /^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$/.test(search.mes) && search.mes <= currentMonth
    ? search.mes : currentMonth;
  const currency = currencies.find((value) => value === search.moneda)
    ?? currencies.find((value) => billing.entries.some((entry) => entry.currency === value && !entry.voided)
      || expenseLedger.expenses.some((expense) => expense.currency === value && !expense.voided))
    ?? "USD";
  const agreementFilter = typeof search.estado === "string" && Object.hasOwn(financeAgreementFilters, search.estado)
    ? search.estado as AgreementFilter : "all";
  const expenseStatus = search.estado === "all" || search.estado === "voided" ? search.estado : "active";
  const expenseCategory = expenseCategoryKeys.find((key) => key === search.categoria) ?? "";
  const expensesReady = expenseLedger.ready && expenseLedger.canManage;
  const expensesMessage = expenseLedger.ready
    ? "Los gastos están disponibles para los miembros de un equipo."
    : "El registro de gastos requiere la migración de Finanzas de este entorno.";

  return (
    <>
      <HeaderBar breadcrumb="Finanzas" />
      <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 py-7 sm:px-6 lg:px-8">
        <PageHeading title="Finanzas" description="Seguí los cobros recibidos, los gastos pagados y el saldo de los acuerdos con clientes."
          action={
            <div className="flex flex-wrap gap-2">
              {view !== "gastos" && billing.ready && clients.length > 0 && (
                <BillingEditor clients={clients} projects={projects} today={today} currency={currency} />
              )}
              {view !== "cobros" && expensesReady && (
                <ExpenseEditor today={today} currency={currency} primary={view === "gastos" || !billing.ready || !clients.length} />
              )}
            </div>
          }
        />
        <div className="grid min-w-0 gap-4 border-b border-lm-line pb-4">
          <Tabs aria-label="Vistas de Finanzas">
            {Object.entries(financeViews).map(([key, label]) => (
              <TabLink key={key} href={financeHref(key as View, currency, month)} active={view === key} className="h-11 px-3 sm:h-8 sm:px-4">
                {label}
              </TabLink>
            ))}
          </Tabs>
          <FinanceFilters view={view} currency={currency} month={month} currentMonth={currentMonth}
            agreementFilter={agreementFilter} expenseCategory={expenseCategory} expenseStatus={expenseStatus} />
        </div>

        {view !== "gastos" && !billing.ready && (
          <p role="status" className="text-sm text-lm-ink-2">Los acuerdos y cobros requieren la migración de Facturación de este entorno.</p>
        )}
        {view !== "cobros" && !expensesReady && <p role="status" className="text-sm text-lm-ink-2">{expensesMessage}</p>}

        {view === "resumen" && (
          <FinanceReports entries={billing.entries} expenses={expenseLedger.expenses} billingReady={billing.ready}
            expensesReady={expensesReady} currency={currency} month={month} today={today}
            overdueHref={financeHref("cobros", currency, month, "overdue")} />
        )}
        {view === "cobros" && billing.ready && (
          <>
            <p className="text-sm text-lm-ink-2">Registro interno de acuerdos y cobros. La emisión de facturas fiscales se realiza por separado.</p>
            <BillingRegister entries={filterFinanceAgreements(billing.entries, currency, agreementFilter, today)}
              currenciesEntries={filterFinanceAgreements(billing.entries, currency, "all", today)}
              clients={clients} projects={projects} today={today} currency={currency} />
          </>
        )}
        {view === "gastos" && expensesReady && (
          <ExpenseRegister today={today} expenses={expenseLedger.expenses.filter((expense) =>
            expense.currency === currency && expense.spent_on.startsWith(month + "-")
            && (expenseCategory === "" || expense.category === expenseCategory)
            && (expenseStatus === "all" || expense.voided === (expenseStatus === "voided")))} />
        )}
      </div>
    </>
  );
}
