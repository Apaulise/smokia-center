"use client";

import { Plus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { CrmEditor } from "@/components/leads/crm/editor";
import { actionSize, controlSize } from "@/components/leads/crm/styles";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { loadAgreementOptions, saveBillingEntry } from "@/lib/billing/actions";
import { currencies, type BillingCurrency, type BillingEntry } from "@/lib/billing/model";
import type { ProjectOption } from "@/lib/crm/model";

type Props = {
  entry?: BillingEntry;
  clients: { id: string; name: string }[];
  projects: ProjectOption[];
  today: string;
  currency?: BillingCurrency;
};

function EntryRows({ entry, today, kind }: Pick<Props, "entry" | "today"> & { kind: "item" | "payment" }) {
  const prefix = useId();
  const items = kind === "item";
  const values = items ? entry?.items.map(({ detail, amount_minor }) => ({ value: detail, amount: amount_minor }))
    : entry?.payments.map(({ paid_on, amount_minor }) => ({ value: paid_on, amount: amount_minor }));
  const [rows, setRows] = useState(() => (values ?? (items ? [{ value: "", amount: undefined }] : []))
    .map((value, index) => ({ ...value, key: String(index) })));

  return (
    <fieldset className="grid gap-3 rounded-lm-md border border-lm-line p-3">
      <legend className="px-1 text-sm font-medium text-lm-ink">{items ? "Ítems del acuerdo" : "Cobros recibidos"}</legend>
      {rows.map(({ key, value, amount }, index) => (
        <div key={key} className="flex flex-wrap items-end gap-2">
          <Field label={items ? "Concepto" : "Fecha de cobro"} htmlFor={prefix + key + "-value"} className="min-w-36 flex-1">
            <Input id={prefix + key + "-value"} name={items ? "item_detail" : "payment_date"}
              type={items ? "text" : "date"} defaultValue={value} required maxLength={items ? 180 : undefined}
              max={items ? undefined : today} className={controlSize} />
          </Field>
          <Field label="Importe" htmlFor={prefix + key + "-amount"} className="min-w-24 flex-1">
            <Input id={prefix + key + "-amount"} name={items ? "item_amount" : "payment_amount"} inputMode="decimal"
              defaultValue={amount === undefined ? "" : (amount / 100).toFixed(2)} required maxLength={14}
              className={controlSize} mono />
          </Field>
          <Button type="button" variant="ghost" className={actionSize} disabled={items && rows.length === 1}
            aria-label={items ? `Quitar ítem ${index + 1}` : `Quitar cobro ${index + 1}`}
            onClick={() => setRows((current) => current.filter((row) => row.key !== key))}><X size={15} /></Button>
        </div>
      ))}
      <Button type="button" variant="secondary" className={`${actionSize} justify-self-start`} disabled={rows.length >= 50}
        onClick={() => setRows((current) => [...current, { key: crypto.randomUUID(), value: items ? "" : today, amount: undefined }])}>
        <Plus size={15} />{items ? "Agregar ítem" : "Agregar cobro"}
      </Button>
    </fieldset>
  );
}

function EntryFields({ entry, clients, projects, today, currency }: Props) {
  const prefix = useId();
  const [client, setClient] = useState(entry?.client_id ?? "");
  const [project, setProject] = useState(entry?.project_id ?? "");
  const hasPayments = Boolean(entry?.payments.length);

  return (
    <>
      {entry && <input type="hidden" name="id" value={entry.id} />}
      <Field label="Acuerdo" htmlFor={prefix + "-title"}>
        <Input id={prefix + "-title"} name="title" defaultValue={entry?.title} required maxLength={160} className={controlSize} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Cliente" htmlFor={prefix + "-client"}>
          <Select id={prefix + "-client"} name="client_id" value={client} required className={controlSize} onChange={(event) => {
            setClient(event.target.value);
            setProject("");
          }}>
            <option value="">Elegí un cliente</option>
            {clients.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </Field>
        <Field label="Proyecto" htmlFor={prefix + "-project"}>
          <Select id={prefix + "-project"} name="project_id" value={project} className={controlSize}
            onChange={(event) => setProject(event.target.value)}>
            <option value="">Sin proyecto</option>
            {projects.filter(({ clientId }) => clientId === client).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </Select>
        </Field>
        <Field label="Fecha de acuerdo" htmlFor={prefix + "-agreed"}>
          <Input id={prefix + "-agreed"} name="agreed_on" type="date" required defaultValue={entry?.agreed_on ?? today}
            className={controlSize} />
        </Field>
        <Field label="Vencimiento" htmlFor={prefix + "-due"}>
          <Input id={prefix + "-due"} name="due_on" type="date" defaultValue={entry?.due_on ?? ""} className={controlSize} />
        </Field>
        <Field label="Moneda" htmlFor={prefix + "-currency"} hint={hasPayments ? "Moneda de los cobros registrados." : undefined}>
          {hasPayments && <input type="hidden" name="currency" value={entry?.currency} />}
          <Select id={prefix + "-currency"} name={hasPayments ? undefined : "currency"} defaultValue={entry?.currency ?? currency ?? "USD"}
            disabled={hasPayments} className={controlSize}>
            {currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
          </Select>
        </Field>
      </div>
      <EntryRows entry={entry} today={today} kind="item" />
      <EntryRows entry={entry} today={today} kind="payment" />
      {entry && (
        <label className="flex items-center gap-2 text-sm text-lm-ink-2">
          <input type="checkbox" name="voided" defaultChecked={entry.voided} disabled={hasPayments} />
          Acuerdo anulado
        </label>
      )}
    </>
  );
}

export function BillingEditor(props: Props) {
  const { entry } = props;
  return (
    <CrmEditor title={entry ? "Editar acuerdo" : "Nuevo acuerdo"} description={entry?.title}
      trigger={entry ? <>Editar <span className="sr-only">{entry.title}</span></> : <><Plus size={16} aria-hidden /> Nuevo acuerdo</>}
      action={saveBillingEntry} revision={entry ? String(entry.version) : undefined} submit="Guardar acuerdo" primary={!entry}>
      <EntryFields {...props} />
    </CrmEditor>
  );
}

export function NewAgreement({ today, currency }: Pick<Props, "today" | "currency">) {
  const [options, setOptions] = useState<Awaited<ReturnType<typeof loadAgreementOptions>> | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  function load() {
    const id = ++request.current;
    setFailed(false);
    setOptions(null);
    void loadAgreementOptions().then(result => {
      if (request.current === id) setOptions(result);
    }).catch(() => { if (request.current === id) setFailed(true); });
  }
  return <CrmEditor title="Nuevo acuerdo" trigger={<><Plus size={16} aria-hidden /> Nuevo acuerdo</>}
    action={saveBillingEntry} submit="Guardar acuerdo" primary onOpen={load} canSubmit={!!options?.clients.length}>
    {failed ? <button type="button" onClick={load}>No se pudieron cargar los clientes. Reintentar</button>
      : !options ? <p role="status">Cargando clientes y proyectos…</p>
      : options.clients.length ? <EntryFields today={today} currency={currency} {...options} />
      : <p role="status">Creá un cliente para registrar el primer acuerdo.</p>}
  </CrmEditor>;
}
