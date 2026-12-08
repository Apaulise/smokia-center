"use client";

import { Plus } from "lucide-react";
import { useId, useState } from "react";
import { CrmEditor } from "@/components/leads/crm/editor";
import { controlSize } from "@/components/leads/crm/styles";
import { Field, Input, Select } from "@/components/ui/field";
import { saveBillingExpense } from "@/lib/billing/actions";
import { expenseCategories, expenseCategoryKeys, type FinanceExpense } from "@/lib/billing/finance";
import { currencies, type BillingCurrency } from "@/lib/billing/model";

type ExpenseProps = { expense?: FinanceExpense; currency: BillingCurrency; today: string; primary?: boolean };

function ExpenseFields({ expense, currency, today }: ExpenseProps) {
  const prefix = useId();
  const [requestId] = useState(() => expense ? "" : crypto.randomUUID());
  const amountId = prefix + "-amount";

  return (
    <>
      {expense
        ? <input type="hidden" name="id" value={expense.id} />
        : <input type="hidden" name="request_id" value={requestId} />}
      <Field label="Concepto" htmlFor={prefix + "-title"}>
        <Input id={prefix + "-title"} name="title" defaultValue={expense?.title} maxLength={160} required className={controlSize} />
      </Field>
      <Field label="Categoría" htmlFor={prefix + "-category"}>
        <Select id={prefix + "-category"} name="category" defaultValue={expense?.category ?? ""} required className={controlSize}>
          <option value="">Elegí una categoría</option>
          {expenseCategoryKeys.map((key) => <option key={key} value={key}>{expenseCategories[key]}</option>)}
        </Select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Importe" htmlFor={amountId} hint={<span id={amountId + "-hint"}>Ejemplo 1500,50</span>}>
          <Input id={amountId} name="amount" inputMode="decimal" aria-describedby={amountId + "-hint"}
            defaultValue={expense ? (expense.amount_minor / 100).toFixed(2) : ""} maxLength={14} required className={controlSize} mono />
        </Field>
        <Field label="Moneda" htmlFor={prefix + "-currency"}>
          <Select id={prefix + "-currency"} name="currency" defaultValue={expense?.currency ?? currency} required className={controlSize}>
            {currencies.map((value) => <option key={value} value={value}>{value}</option>)}
          </Select>
        </Field>
        <Field label="Fecha de pago" htmlFor={prefix + "-spent"}>
          <Input id={prefix + "-spent"} name="spent_on" type="date" defaultValue={expense?.spent_on ?? today}
            min="0001-01-01" max={today} required className={controlSize} />
        </Field>
      </div>
      {expense && (
        <label className="flex min-h-11 items-center gap-2 text-sm text-lm-ink-2">
          <input type="checkbox" name="voided" defaultChecked={expense.voided} /> Gasto anulado
        </label>
      )}
    </>
  );
}

export function ExpenseEditor(props: ExpenseProps) {
  const { expense, primary } = props;
  return (
    <CrmEditor
      title={expense ? "Editar gasto" : "Nuevo gasto"}
      description={expense ? expense.title : "Registrá un gasto pagado por el equipo."}
      trigger={expense ? <>Editar <span className="sr-only">{expense.title}</span></> : <><Plus size={16} aria-hidden /> Nuevo gasto</>}
      action={saveBillingExpense} revision={expense ? String(expense.version) : undefined} submit="Guardar gasto" primary={primary}
    >
      <ExpenseFields {...props} />
    </CrmEditor>
  );
}
