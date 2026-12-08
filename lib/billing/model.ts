import { z } from "zod";

export const currencies = ["USD", "ARS", "EUR", "BRL", "UYU"] as const;
export type BillingCurrency = (typeof currencies)[number];

export function billingToday(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(now);
}

export function formatBillingDate(date: string) {
  return new Intl.DateTimeFormat("es-AR", { timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export const billingAmountSchema = z.number("Ingresá un importe con hasta dos decimales.").int()
  .min(1, "El importe debe ser mayor a cero.").max(100_000_000_000, "Un importe supera el máximo permitido.");
export const billingDateSchema = z.iso.date("Ingresá una fecha válida.");
const item = z.object({
  detail: z.string().trim().min(1, "Completá el concepto de cada ítem.").max(180),
  amount_minor: billingAmountSchema,
});
export const billingPaymentSchema = z.object({ paid_on: billingDateSchema, amount_minor: billingAmountSchema });

export const billingEntrySchema = z.object({
  client_id: z.uuid("Elegí un cliente."),
  project_id: z.uuid().nullable(),
  title: z.string().trim().min(1, "Completá el nombre del acuerdo.").max(160),
  currency: z.enum(currencies, "Elegí una moneda."),
  agreed_on: billingDateSchema,
  due_on: billingDateSchema.nullable(),
  voided: z.boolean(),
  items: z.array(item).min(1, "Cargá al menos un ítem.").max(50),
  payments: z.array(billingPaymentSchema).max(50),
}).superRefine((entry, context) => {
  if (entry.due_on && entry.due_on < entry.agreed_on) {
    context.addIssue({ code: "custom", message: "El vencimiento tiene que ser igual o posterior al acuerdo." });
  }
  if (entry.payments.some(({ paid_on }) => paid_on > billingToday())) {
    context.addIssue({ code: "custom", message: "La fecha de cobro no puede estar en el futuro." });
  }
  const { agreed, collected } = getBillingAmounts(entry, "");
  if (collected > agreed) context.addIssue({ code: "custom", message: "Los cobros superan el total acordado." });
  if (entry.voided && collected > 0) context.addIssue({ code: "custom", message: "Un acuerdo con cobros registrados no se puede anular." });
});

export type BillingInput = z.infer<typeof billingEntrySchema>;
export type BillingEntry = BillingInput & { id: string; version: number };

export const billingStatuses = {
  pending: "Pendiente",
  partial: "Cobro parcial",
  overdue: "Vencido",
  paid: "Cobrado",
  voided: "Anulado",
} as const;

export function getBillingAmounts(entry: BillingInput, today: string) {
  const agreed = entry.items.reduce((sum, item) => sum + item.amount_minor, 0);
  const collected = entry.payments.reduce((sum, payment) => sum + payment.amount_minor, 0);
  const outstanding = entry.voided ? 0 : agreed - collected;
  const status = entry.voided ? "voided" : outstanding === 0 ? "paid"
    : entry.due_on && entry.due_on < today ? "overdue" : collected > 0 ? "partial" : "pending";
  return { agreed, collected, outstanding, status } as const;
}

export function summarizeBilling(entries: BillingInput[], today: string) {
  const totals = new Map<BillingCurrency, { currency: BillingCurrency; agreed: number; collected: number; outstanding: number }>();
  for (const entry of entries) {
    if (entry.voided) continue;
    const summary = totals.get(entry.currency) ?? { currency: entry.currency, agreed: 0, collected: 0, outstanding: 0 };
    const { agreed, collected, outstanding } = getBillingAmounts(entry, today);
    summary.agreed += agreed;
    summary.collected += collected;
    summary.outstanding += outstanding;
    totals.set(entry.currency, summary);
  }
  return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export function formatBillingAmount(minor: number, currency: BillingCurrency) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency, currencyDisplay: "code" }).format(minor / 100);
}

export function parseBillingAmount(value: FormDataEntryValue | null) {
  if (typeof value !== "string") return NaN;
  const parts = /^([0-9]{1,10})(?:[.,]([0-9]{1,2}))?$/.exec(value.trim());
  if (!parts) return NaN;
  return Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"));
}
