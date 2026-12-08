"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { acquisitionSources } from "@/lib/leads/acquisition";
import { createLeadManually } from "@/lib/leads/actions";
import { LEAD_STATUSES, STATUS_LABEL } from "@/lib/leads/status";

const DEFAULT_LIST = "Oportunidades";

export function NewAgencyLead({ lists }: { lists: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)} className="min-h-11">
        <Plus size={16} aria-hidden /> Nuevo lead
      </Button>
      {open ? <LeadForm lists={lists} close={() => setOpen(false)} /> : null}
    </>
  );
}

function LeadForm({ lists, close }: { lists: { id: string; name: string }[]; close: () => void }) {
  const router = useRouter();
  const [state, submit, pending] = useActionState(async (_: Awaited<ReturnType<typeof createLeadManually>>, data: FormData) => {
    if (!data.get("leadListId")) data.set("newListName", DEFAULT_LIST);
    const result = await createLeadManually(null, data);
    if (result?.ok) {
      close();
      router.push(`/leads/${result.leadId}`);
    }
    return result;
  }, null);
  const defaultList = lists.find(({ name }) => name === DEFAULT_LIST)?.id ?? "";

  return (
    <Dialog open onClose={() => { if (!pending) close(); }} title="Nuevo lead">
      <form action={submit} className="grid gap-4">
        <Field label="Nombre o empresa" htmlFor="agency-lead-name">
          <Input id="agency-lead-name" name="name" required minLength={2} maxLength={120} autoComplete="organization" className="min-h-11 text-base sm:text-sm" autoFocus />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Correo (opcional)" htmlFor="agency-lead-email">
            <Input id="agency-lead-email" name="email" type="email" maxLength={160} className="min-h-11 text-base sm:text-sm" />
          </Field>
          <Field label="Teléfono (opcional)" htmlFor="agency-lead-phone">
            <Input id="agency-lead-phone" name="phone" type="tel" maxLength={40} className="min-h-11 text-base sm:text-sm" />
          </Field>
          <Field label="Origen" htmlFor="agency-lead-source">
            <Select id="agency-lead-source" name="source" defaultValue="" className="min-h-11">
              <option value="">Sin registrar</option>
              {acquisitionSources.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label="Etapa" htmlFor="agency-lead-status">
            <Select id="agency-lead-status" name="status" defaultValue="NUEVO" className="min-h-11">
              {LEAD_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Lista" htmlFor="agency-lead-list">
          <Select id="agency-lead-list" name="leadListId" defaultValue={defaultList} className="min-h-11">
            {!defaultList ? <option value="">Oportunidades (crear lista)</option> : null}
            {lists.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </Field>
        <Field label="Notas (opcional)" htmlFor="agency-lead-notes">
          <Textarea id="agency-lead-notes" name="notes" maxLength={2000} className="text-base sm:text-sm" />
        </Field>
        {state && !state.ok ? <p role="alert" className="text-sm text-lm-danger">{state.message}</p> : null}
        <div className="flex justify-end gap-2 border-t border-lm-line pt-4">
          <Button type="button" variant="ghost" disabled={pending} onClick={close} className="min-h-11">Cancelar</Button>
          <Button type="submit" variant="primary" disabled={pending} className="min-h-11">{pending ? "Guardando…" : "Cargar lead"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
