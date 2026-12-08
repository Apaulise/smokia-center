import assert from "node:assert/strict";
import test from "node:test";
import {
  filterFinanceAgreements,
  financeExpenseSchema,
  getReceivableAging,
  recentFinanceMonths,
  summarizeFinanceMonth,
} from "../lib/billing/finance.ts";

const agreement = {
  client_id: "3a05d99c-db04-4bff-adcf-5c68006baf08",
  project_id: null,
  title: "Implementación",
  agreed_on: "2025-10-15",
  due_on: "2025-12-31",
  currency: "USD",
  voided: false,
  items: [{ detail: "Implementación", amount_minor: 25000 }],
  payments: [
    { paid_on: "2025-11-30", amount_minor: 3000 },
    { paid_on: "2025-12-01", amount_minor: 5000 },
    { paid_on: "2026-01-01", amount_minor: 4000 },
  ],
};

const expense = {
  title: "Infraestructura cloud",
  category: "software",
  currency: "USD",
  spent_on: "2025-12-01",
  amount_minor: 2100,
  voided: false,
};

test("flujo mensual: toma fechas de cobro y gasto, separa monedas y excluye anulados", () => {
  assert.deepEqual(summarizeFinanceMonth(
    [agreement, { ...agreement, currency: "ARS" }, { ...agreement, voided: true, payments: [] }],
    [expense, { ...expense, currency: "ARS" }, { ...expense, voided: true }, { ...expense, spent_on: "2026-01-01" }],
    "2025-12",
    "USD",
  ), { collected: 5000, spent: 2100, net: 2900 });
  assert.deepEqual(summarizeFinanceMonth([], [expense], "2025-12", "USD"),
    { collected: 0, spent: 2100, net: -2100 });
  assert.deepEqual(recentFinanceMonths("2026-02"), ["2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02"]);
});

test("cartera: cada saldo aparece una vez y el vencimiento de hoy aún está en término", () => {
  const toAge = [
    agreement,
    { ...agreement, due_on: null },
    { ...agreement, due_on: "2026-01-01" },
    { ...agreement, due_on: "2025-12-02" },
    { ...agreement, due_on: "2025-12-01" },
    { ...agreement, due_on: "2025-11-01" },
    { ...agreement, agreed_on: "2025-09-01", due_on: "2025-09-01" },
    { ...agreement, payments: [{ paid_on: "2025-12-10", amount_minor: 25000 }] },
    { ...agreement, voided: true, payments: [] },
    { ...agreement, currency: "ARS" },
  ];
  assert.deepEqual(getReceivableAging(toAge, "USD", "2026-01-01").map(({ count, amount }) => [count, amount]),
    [[1, 13000], [1, 13000], [2, 26000], [1, 13000], [1, 13000], [1, 13000]]);
  assert.equal(filterFinanceAgreements(toAge, "USD", "pending", "2026-01-01").length, 7);
  assert.equal(filterFinanceAgreements(toAge, "USD", "paid", "2026-01-01").length, 1);
  assert.equal(filterFinanceAgreements(toAge, "USD", "overdue", "2026-01-01").length, 5);
  assert.equal(filterFinanceAgreements(toAge, "USD", "voided", "2026-01-01").length, 1);
});

test("gastos: sólo acepta categorías vigentes, importes enteros positivos y fechas reales hasta hoy", () => {
  assert.ok(financeExpenseSchema.safeParse(expense).success);
  for (const invalid of [
    { category: "inventada" }, { amount_minor: 10.2 }, { amount_minor: 0 }, { spent_on: "2040-01-01" },
    { spent_on: "2025-02-30" }, { title: " " }, { currency: "BTC" },
  ]) {
    assert.equal(financeExpenseSchema.safeParse({ ...expense, ...invalid }).success, false);
  }
});
