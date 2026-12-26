"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { CrmResult } from "@/lib/crm/actions";
import { missingCrm } from "@/lib/crm/db";
import { createClient, requireUser } from "@/lib/supabase/server";
import { listBillingClients } from "./queries";
import { listProjectOptions } from "@/lib/crm/projects/queries";
import { asBilling } from "./db";
import { financeExpenseSchema } from "./finance";
import { billingEntrySchema, billingPaymentSchema, billingToday, getBillingAmounts, parseBillingAmount } from "./model";

const recordId = z.uuid();
const recordVersion = z.coerce.number().int().positive().max(2_147_483_647);

function revalidateBilling() {
  revalidatePath("/facturacion");
  revalidatePath("/leads/agencia");
  revalidatePath("/leads/objetivo");
}

export async function saveBillingEntry(_previous: CrmResult | null, form: FormData): Promise<CrmResult> {
  await requireUser();
  const itemAmounts = form.getAll("item_amount");
  const paymentAmounts = form.getAll("payment_amount");
  const parsed = billingEntrySchema.safeParse({
    title: form.get("title"),
    client_id: form.get("client_id"),
    project_id: form.get("project_id") || null,
    currency: form.get("currency"),
    agreed_on: form.get("agreed_on"),
    due_on: form.get("due_on") || null,
    voided: form.get("voided") === "on",
    items: form.getAll("item_detail").map((detail, index) => ({
      detail, amount_minor: parseBillingAmount(itemAmounts[index]),
    })),
    payments: form.getAll("payment_date").map((paid_on, index) => ({
      paid_on, amount_minor: parseBillingAmount(paymentAmounts[index]),
    })),
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisá los datos del acuerdo." };

  const id = form.get("id");
  const version = Number(form.get("edit_version"));
  if (id !== null && (!z.uuid().safeParse(id).success || !Number.isSafeInteger(version) || version < 1)) {
    return { ok: false, message: "El acuerdo o su versión son inválidos." };
  }

  const db = asBilling(await createClient());
  const write = typeof id === "string"
    ? db.from("crm_billing_entries").update(parsed.data).eq("id", id).eq("version", version)
    : db.from("crm_billing_entries").insert(parsed.data);
  const { data, error } = await write.select("id").maybeSingle();
  if (error) {
    if (missingCrm(error)) return { ok: false, message: "Aplicá la migración de Facturación para guardar acuerdos." };
    if (error.code === "23503" || error.code === "42501") return { ok: false, message: "El cliente o proyecto no está disponible." };
    if (error.code === "23514") return { ok: false, message: "Revisá los importes, fechas y moneda del acuerdo." };
    console.error("saveBillingEntry", error.code);
    return { ok: false, message: "No se pudo guardar el acuerdo." };
  }
  if (!data) return { ok: false, message: "El acuerdo cambió o ya no está disponible. Actualizá la página y volvé a abrirlo." };

  revalidateBilling();
  return { ok: true, message: "Acuerdo guardado." };
}

export async function registerBillingPayment(_previous: CrmResult | null, form: FormData): Promise<CrmResult> {
  await requireUser();
  const id = recordId.safeParse(form.get("id"));
  const version = recordVersion.safeParse(form.get("edit_version"));
  if (!id.success || !version.success) return { ok: false, message: "El acuerdo o su versión son inválidos." };

  const payment = billingPaymentSchema.safeParse({
    paid_on: form.get("paid_on"), amount_minor: parseBillingAmount(form.get("amount")),
  });
  if (!payment.success) return { ok: false, message: payment.error.issues[0]?.message ?? "Revisá los datos del cobro." };
  const today = billingToday();
  if (payment.data.paid_on > today) return { ok: false, message: "La fecha de cobro no puede estar en el futuro." };

  const db = asBilling(await createClient());
  const { data: entry, error: readError } = await db.from("crm_billing_entries").select("*")
    .eq("id", id.data).eq("version", version.data).maybeSingle();
  const stale = "El acuerdo cambió o ya no está disponible. Actualizá la página y volvé a abrirlo.";
  if (readError) return { ok: false, message: "No se pudo verificar el saldo del acuerdo." };
  if (!entry) return { ok: false, message: stale };
  if (entry.voided) return { ok: false, message: "El acuerdo está anulado." };
  if (entry.payments.length >= 50) return { ok: false, message: "El acuerdo alcanzó el límite de 50 cobros." };
  if (payment.data.amount_minor > getBillingAmounts(entry, today).outstanding) {
    return { ok: false, message: "El importe del cobro supera el saldo pendiente." };
  }

  const { data, error } = await db.from("crm_billing_entries").update({ payments: [...entry.payments, payment.data] })
    .eq("id", id.data).eq("version", version.data).select("id").maybeSingle();
  if (error) {
    console.error("registerBillingPayment", error.code);
    return { ok: false, message: "No se pudo registrar el cobro." };
  }
  if (!data) return { ok: false, message: stale };

  revalidateBilling();
  return { ok: true, message: "Cobro registrado." };
}

export async function saveBillingExpense(_previous: CrmResult | null, form: FormData): Promise<CrmResult> {
  await requireUser();
  const isEdit = form.has("id");
  const id = recordId.safeParse(form.get(isEdit ? "id" : "request_id"));
  const version = recordVersion.safeParse(form.get("edit_version"));
  if (!id.success || (isEdit && !version.success)) {
    return { ok: false, message: "El gasto o su versión son inválidos." };
  }
  const parsed = financeExpenseSchema.safeParse({
    title: form.get("title"), category: form.get("category"), currency: form.get("currency"),
    spent_on: form.get("spent_on"), amount_minor: parseBillingAmount(form.get("amount")),
    voided: isEdit && form.get("voided") === "on",
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Revisá los datos del gasto." };

  const db = asBilling(await createClient());
  const values = parsed.data;
  const write = isEdit && version.success
    ? db.from("crm_billing_expenses").update(values).eq("id", id.data).eq("version", version.data)
    : db.from("crm_billing_expenses").insert({ request_id: id.data, ...values });
  const { data, error } = await write.select("id").maybeSingle();
  let saved = Boolean(data);
  if (error?.code === "23505" && !isEdit) {
    const { data: existing } = await db.from("crm_billing_expenses").select("id")
      .eq("request_id", id.data).eq("title", values.title).eq("category", values.category).eq("currency", values.currency)
      .eq("spent_on", values.spent_on).eq("amount_minor", values.amount_minor).eq("voided", values.voided).maybeSingle();
    saved = Boolean(existing);
  }
  if (error && !saved) {
    if (missingCrm(error)) return { ok: false, message: "La migración de gastos todavía no está disponible en este entorno." };
    if (error.code === "42501") return { ok: false, message: "Necesitás pertenecer a un equipo para guardar gastos." };
    if (error.code === "23514") return { ok: false, message: "Revisá el importe, la fecha, la moneda y la categoría." };
    console.error("saveBillingExpense", error.code);
    return { ok: false, message: "No se pudo guardar el gasto." };
  }
  if (!saved) return { ok: false, message: "El gasto cambió o ya no está disponible. Actualizá la página y volvé a abrirlo." };

  revalidatePath("/facturacion");
  revalidatePath("/leads/agencia");
  return { ok: true, message: "Gasto guardado." };
}

export async function loadAgreementOptions() {
  await requireUser();
  const [clients, projects] = await Promise.all([listBillingClients(), listProjectOptions()]);
  return { clients, projects };
}
