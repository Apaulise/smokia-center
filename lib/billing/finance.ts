import { z } from "zod";
import {
  billingAmountSchema, billingDateSchema, billingToday, currencies, getBillingAmounts,
  type BillingCurrency, type BillingInput,
} from "@/lib/billing/model";

export const expenseCategories = {
  software: "Software e infraestructura",
  contractors: "Colaboradores y servicios",
  marketing: "Marketing y publicidad",
  operations: "Operación y administración",
  taxes: "Impuestos y comisiones",
  other: "Otros",
} as const;

export const expenseCategoryKeys = Object.keys(expenseCategories) as (keyof typeof expenseCategories)[];

export const financeExpenseSchema = z.object({
  title: z.string().trim().min(1, "Completá el concepto del gasto.").max(160),
  category: z.enum(expenseCategoryKeys, "Elegí una categoría."),
  currency: z.enum(currencies, "Elegí una moneda."),
  spent_on: billingDateSchema.refine((date) => date >= "0001-01-01" && date <= billingToday(), {
    message: "Ingresá una fecha de gasto válida hasta hoy.",
  }),
  amount_minor: billingAmountSchema,
  voided: z.boolean(),
});

export type FinanceExpenseInput = z.infer<typeof financeExpenseSchema>;
export type FinanceExpense = FinanceExpenseInput & { id: string; version: number };

export const financeAgreementFilters = {
  all: "Todos",
  pending: "Por cobrar",
  overdue: "Vencidos",
  paid: "Cobrados",
  voided: "Anulados",
} as const;

export function filterFinanceAgreements<T extends BillingInput>(
  entries: T[],
  currency: BillingCurrency,
  filter: keyof typeof financeAgreementFilters,
  today: string,
) {
  return entries.filter((entry) => {
    if (entry.currency !== currency) return false;
    if (filter === "all") return true;
    const { status, outstanding } = getBillingAmounts(entry, today);
    return filter === "pending" ? outstanding > 0 : status === filter;
  });
}

export function summarizeFinanceMonth(
  entries: BillingInput[],
  expenses: FinanceExpenseInput[],
  month: string,
  currency: BillingCurrency,
) {
  let collected = 0;
  let spent = 0;
  for (const entry of entries) {
    if (entry.voided || entry.currency !== currency) continue;
    for (const payment of entry.payments) {
      if (payment.paid_on.startsWith(month + "-")) collected += payment.amount_minor;
    }
  }
  for (const expense of expenses) {
    if (!expense.voided && expense.currency === currency && expense.spent_on.startsWith(month + "-")) {
      spent += expense.amount_minor;
    }
  }
  return { collected, spent, net: collected - spent };
}

export function recentFinanceMonths(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  const last = year * 12 + monthNumber - 1;
  const months: string[] = [];
  for (let index = Math.max(12, last - 5); index <= last; index++) {
    const periodYear = String(Math.floor(index / 12)).padStart(4, "0");
    const periodMonth = String(index % 12 + 1).padStart(2, "0");
    months.push(periodYear + "-" + periodMonth);
  }
  return months;
}

export function getReceivableAging(entries: BillingInput[], currency: BillingCurrency, today: string) {
  const current = { label: "En término", count: 0, amount: 0 };
  const undated = { label: "Sin vencimiento", count: 0, amount: 0 };
  const overdue = [
    { label: "1–30 días", until: 30, count: 0, amount: 0 },
    { label: "31–60 días", until: 60, count: 0, amount: 0 },
    { label: "61–90 días", until: 90, count: 0, amount: 0 },
    { label: "Más de 90 días", until: Infinity, count: 0, amount: 0 },
  ];
  const asUtc = (date: string) => Date.parse(date + "T00:00:00Z");
  for (const entry of entries) {
    if (entry.currency !== currency) continue;
    const { outstanding, status } = getBillingAmounts(entry, today);
    if (outstanding <= 0) continue;
    const daysLate = entry.due_on ? (asUtc(today) - asUtc(entry.due_on)) / 86_400_000 : 0;
    const bucket = status === "overdue"
      ? overdue.find(({ until }) => daysLate <= until)
      : entry.due_on ? current : undated;
    if (bucket) {
      bucket.count += 1;
      bucket.amount += outstanding;
    }
  }
  return [current, undated, ...overdue];
}
