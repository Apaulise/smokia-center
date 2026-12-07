import assert from "node:assert/strict";
import test from "node:test";
import { billingEntrySchema, getBillingAmounts, summarizeBilling } from "../lib/billing/model.ts";

const agreement = {
  client_id: "3a05d99c-db04-4bff-adcf-5c68006baf08",
  project_id: null,
  title: "Implementación",
  agreed_on: "2026-11-20",
  due_on: "2026-12-10",
  currency: "USD",
  voided: false,
  items: [{ detail: "Implementación", amount_minor: 25010 }],
  payments: [{ paid_on: "2026-11-28", amount_minor: 12505 }],
};

test("calcula el saldo en centavos y distingue un cobro parcial de un atraso", () => {
  assert.deepEqual(getBillingAmounts(agreement, "2026-12-10"), {
    agreed: 25010, collected: 12505, outstanding: 12505, status: "partial",
  });
  assert.equal(getBillingAmounts(agreement, "2026-12-11").status, "overdue");
  assert.equal(getBillingAmounts({ ...agreement, payments: [{ paid_on: "2026-11-28", amount_minor: 25010 }] }, "2026-12-11").status, "paid");
});

test("agrupa por moneda y excluye acuerdos anulados", () => {
  assert.deepEqual(summarizeBilling([
    agreement,
    { ...agreement, currency: "ARS", payments: [] },
    { ...agreement, voided: true, payments: [] },
  ], "2026-12-06"), [
    { currency: "ARS", agreed: 25010, collected: 0, outstanding: 25010 },
    { currency: "USD", agreed: 25010, collected: 12505, outstanding: 12505 },
  ]);
});

test("rechaza cobros superiores al acuerdo, anulaciones con cobros y fechas incoherentes", () => {
  assert.ok(billingEntrySchema.safeParse(agreement).success);
  assert.equal(billingEntrySchema.safeParse({ ...agreement, payments: [{ ...agreement.payments[0], amount_minor: 25011 }] }).success, false);
  assert.equal(billingEntrySchema.safeParse({ ...agreement, voided: true }).success, false);
  assert.equal(billingEntrySchema.safeParse({ ...agreement, due_on: "2026-11-19" }).success, false);
  assert.equal(billingEntrySchema.safeParse({ ...agreement, due_on: "2026-02-31" }).success, false);
});
