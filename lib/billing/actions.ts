"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { CrmResult } from "@/lib/crm/actions";
import { missingCrm } from "@/lib/crm/db";
import { createClient, requireUser } from "@/lib/supabase/server";
import { asBilling } from "./db";
import { billingEntrySchema, parseBillingAmount } from "./model";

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

  revalidatePath("/facturacion");
  revalidatePath("/leads/objetivo");
  return { ok: true, message: "Acuerdo guardado." };
}
