import { cache } from "react";
import { missingCrm, readCrmPages } from "@/lib/crm/db";
import { createClient } from "@/lib/supabase/server";
import { asBilling } from "./db";

export const listBillingEntries = cache(async () => {
  const db = asBilling(await createClient());
  const { data, error } = await readCrmPages((from, to) =>
    db.from("crm_billing_entries").select("id,client_id,project_id,title,currency,agreed_on,due_on,voided,items,payments,version")
      .order("agreed_on", { ascending: false }).order("id").range(from, to));
  if (error && !missingCrm(error)) throw new Error("No se pudieron cargar los acuerdos de facturación.");
  return { ready: !error, entries: data };
});

export const listBillingExpenses = cache(async () => {
  const db = asBilling(await createClient());
  const [membership, { data, error }] = await Promise.all([
    db.from("team_members").select("team_id").maybeSingle(),
    readCrmPages((from, to) => db.from("crm_billing_expenses")
      .select("id,title,category,currency,spent_on,amount_minor,voided,version")
      .order("spent_on", { ascending: false }).order("id").range(from, to)),
  ]);
  if (membership.error && !missingCrm(membership.error)) throw new Error("No se pudo verificar el equipo de Finanzas.");
  if (error && !missingCrm(error)) throw new Error("No se pudieron cargar los gastos de Finanzas.");
  return { ready: !error && !membership.error, canManage: Boolean(membership.data), expenses: data };
});

export const listBillingClients = cache(async () => {
  const db = await createClient();
  const { data, error } = await readCrmPages((from, to) =>
    db.from("crm_clients").select("id,name").order("name").order("id").range(from, to));
  if (error && !missingCrm(error)) throw new Error("No se pudieron cargar los clientes de facturación.");
  return data;
});

export const getCollectedRevenue = cache(async (currency: string, from: string, to: string): Promise<number | null> => {
  const { data, error } = await asBilling(await createClient()).rpc("crm_billing_collected", {
    p_currency: currency, p_from: from, p_to: to,
  });
  if (error && !missingCrm(error)) {
    console.error("crm_billing_collected", error.code);
    return null;
  }
  return data === null ? null : Number(data);
});
