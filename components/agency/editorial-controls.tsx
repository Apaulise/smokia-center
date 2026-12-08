"use client";

import { Plus } from "lucide-react";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { addEditorialIdea, moveEditorialItem } from "@/lib/agency/editorial-actions";
import { CONTENT_KINDS, CONTENT_OBJECTIVES, EDITABLE_STATUSES, KIND_LABEL, OBJECTIVE_LABEL, STATUS_LABEL, type ContentStatus } from "@/lib/brand/planner/schema";

export function NewEditorialIdea() {
  const [state, action, pending] = useActionState(addEditorialIdea, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-end">
      <Field label="Título de la idea" htmlFor="editorial-title">
        <Input id="editorial-title" name="title" required maxLength={200} placeholder="¿Qué querés contar?" className="min-h-11 text-base sm:text-sm" />
      </Field>
      <Field label="Formato" htmlFor="editorial-format">
        <Select id="editorial-format" name="kind" className="min-h-11">
          {CONTENT_KINDS.map((kind) => <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>)}
        </Select>
      </Field>
      <Field label="Objetivo" htmlFor="editorial-objective">
        <Select id="editorial-objective" name="objective" className="min-h-11">
          <option value="">Sin definir</option>
          {CONTENT_OBJECTIVES.map((objective) => <option key={objective} value={objective}>{OBJECTIVE_LABEL[objective]}</option>)}
        </Select>
      </Field>
      <Button type="submit" variant="primary" disabled={pending} className="min-h-11">
        <Plus size={16} aria-hidden />{pending ? "Guardando…" : "Guardar idea"}
      </Button>
      {state ? (
        <p role={state.ok ? "status" : "alert"} className={`text-sm sm:col-span-full ${state.ok ? "text-lm-success" : "text-lm-danger"}`}>{state.message}</p>
      ) : null}
    </form>
  );
}

export function EditorialStageControl({ id, status, title }: { id: string; status: ContentStatus; title: string }) {
  const [state, action, pending] = useActionState(moveEditorialItem, null);
  return (
    <form action={action} className="mt-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="from" value={status} />
      <Select
        name="to"
        defaultValue=""
        aria-label={`Mover ${title} a otra etapa`}
        disabled={pending}
        className="min-h-10"
        onChange={(event) => { if (event.currentTarget.value) event.currentTarget.form?.requestSubmit(); }}
      >
        <option value="" disabled>{pending ? "Moviendo…" : "Cambiar etapa"}</option>
        {EDITABLE_STATUSES.filter((target) => target !== status).map((target) => (
          <option key={target} value={target}>{STATUS_LABEL[target]}</option>
        ))}
      </Select>
      {state && !state.ok ? <p role="alert" className="mt-1 text-xs text-lm-danger">{state.message}</p> : null}
    </form>
  );
}
