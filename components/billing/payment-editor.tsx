"use client";

import { useId } from "react";
import { CrmEditor } from "@/components/leads/crm/editor";
import { controlSize } from "@/components/leads/crm/styles";
import { Field, Input } from "@/components/ui/field";
import { registerBillingPayment } from "@/lib/billing/actions";
import { billingAmountSchema, formatBillingAmount, type BillingCurrency } from "@/lib/billing/model";

export function PaymentEditor({ id, version, title, currency, outstanding, today }: {
  id: string; version: number; title: string; currency: BillingCurrency; outstanding: number; today: string;
}) {
  const prefix = useId();
  return (
    <CrmEditor
      title="Registrar cobro"
      description={title + " · Saldo " + formatBillingAmount(outstanding, currency)}
      trigger={<>Registrar cobro <span className="sr-only">de {title}</span></>}
      action={registerBillingPayment} revision={String(version)} submit="Guardar cobro"
    >
      <input type="hidden" name="id" value={id} />
      <Field label={"Importe en " + currency} htmlFor={prefix + "-amount"}>
        <Input id={prefix + "-amount"} name="amount" inputMode="decimal"
          defaultValue={billingAmountSchema.safeParse(outstanding).success ? (outstanding / 100).toFixed(2) : ""}
          maxLength={14} required className={controlSize} mono />
      </Field>
      <Field label="Fecha de cobro" htmlFor={prefix + "-date"}>
        <Input id={prefix + "-date"} name="paid_on" type="date" defaultValue={today} min="0001-01-01" max={today} required className={controlSize} />
      </Field>
    </CrmEditor>
  );
}
