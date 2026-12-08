"use client";

import { CheckCircle2, Loader2, Trash2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";

import { CrmPicker } from "@/components/leads/crm/picker";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { createAppointment, deleteAppointment, updateAppointment } from "@/lib/leads/actions";
import {
  APPOINTMENT_STATUSES,
  APPOINTMENT_STATUS_LABEL,
  CALL_OUTCOMES,
  CALL_OUTCOME_LABEL,
  CALL_TYPES,
  CALL_TYPE_LABEL,
  type AppointmentStatus,
  type CallType,
} from "@/lib/leads/appointments";
import { isoDateOf, timeOfDay } from "@/lib/leads/calendar";
import type { AppointmentWithLead } from "@/lib/leads/queries";
import { LEAD_STATUSES, STATUS_LABEL } from "@/lib/leads/status";

type RecordOption = { id: string; name: string };

const DURATIONS = [
  { value: "15", label: "15 min" },
  { value: "30", label: "30 min" },
  { value: "45", label: "45 min" },
  { value: "60", label: "1 hora" },
  { value: "90", label: "1 hora 30" },
];

/**
 * Crear o editar un turno (Plan §1.5, Design System §05.B "Nuevo turno") — un
 * solo formulario para ambos casos.
 */
export function AppointmentDialog({
  mode,
  appointment,
  leads,
  clients,
  defaultStartsAt,
  defaultCallType,
  onClose,
}: {
  mode: "create" | "edit";
  appointment?: AppointmentWithLead;
  leads: RecordOption[];
  clients: RecordOption[];
  defaultStartsAt?: string;
  defaultCallType?: CallType;
  onClose: () => void;
}) {
  const { confirm, confirmDialog } = useConfirm();
  const router = useRouter();
  const [state, formAction, pending] = useActionState(mode === "edit" ? updateAppointment : createAppointment, null);
  const [deleting, setDeleting] = useState(false);

  const [reference, setReference] = useState(
    appointment?.lead_id ? `lead:${appointment.lead_id}` : appointment?.client_id ? `client:${appointment.client_id}` : "",
  );
  const [status, setStatus] = useState(appointment?.status ?? "AGENDADA");
  const [deleteError, setDeleteError] = useState(false);

  useEffect(() => {
    if (state?.ok) {
      router.refresh();
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const startsAtDefault = appointment ? `${isoDateOf(appointment.starts_at)}T${timeOfDay(appointment.starts_at)}` : defaultStartsAt;
  const durationDefault = appointment
    ? String(Math.round((new Date(appointment.ends_at).getTime() - new Date(appointment.starts_at).getTime()) / 60_000))
    : "30";

  const [referenceKind, referenceId] = reference.split(":");
  const leadId = referenceKind === "lead" ? referenceId : null;
  const clientId = referenceKind === "client" ? referenceId : null;
  const showOutcome = mode === "edit" && status === "REALIZADA";
  const showAdvanceLead = showOutcome && leadId;
  const options = [
    { value: "", label: "Sin vínculo" },
    ...leads.map(({ id, name }) => ({ value: `lead:${id}`, label: name, group: "Leads" })),
    ...clients.map(({ id, name }) => ({ value: `client:${id}`, label: name, group: "Clientes" })),
  ];
  if (reference && !options.some((option) => option.value === reference)) {
    options.push({ value: reference, label: appointment?.leads?.name ?? appointment?.crm_clients?.name ?? "Vínculo actual" });
  }

  async function handleDelete() {
    if (!appointment) return;
    if (!(await confirm({ title: "¿Eliminar este turno?", description: "No se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    setDeleting(true);
    setDeleteError(false);
    if (await deleteAppointment(appointment.id)) {
      router.refresh();
      onClose();
    } else {
      setDeleteError(true);
      setDeleting(false);
    }
  }

  return (
    <>
      <Dialog open onClose={onClose} title={mode === "edit" ? "Editar llamada" : "Agendar llamada"} description={appointment?.leads?.name ?? appointment?.crm_clients?.name}>
        <form action={formAction} className="flex flex-col gap-4">
          {appointment ? <input type="hidden" name="id" value={appointment.id} /> : null}
          {leadId ? <input type="hidden" name="leadId" value={leadId} /> : null}
          {clientId ? <input type="hidden" name="clientId" value={clientId} /> : null}

          <Field label="Título" htmlFor="title">
            <Input id="title" name="title" defaultValue={appointment?.title} required />
          </Field>

          <Field label="Tipo de llamada" htmlFor="callType">
            <Select id="callType" name="callType" defaultValue={appointment?.call_type ?? defaultCallType ?? ""}>
              <option value="">Sin tipo</option>
              {CALL_TYPES.map((type) => <option key={type} value={type}>{CALL_TYPE_LABEL[type]}</option>)}
            </Select>
          </Field>

          <Field label="Lead o cliente (opcional)" htmlFor="callContext">
            <CrmPicker id="callContext" label="Lead o cliente" value={reference} onChange={setReference}
              options={options} placeholder="Sin vínculo" />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Fecha y hora" htmlFor="startsAt" hint="Hora de Buenos Aires">
              <Input id="startsAt" name="startsAt" type="datetime-local" defaultValue={startsAtDefault} required mono />
            </Field>
            <Field label="Duración" htmlFor="durationMinutes">
              <Select id="durationMinutes" name="durationMinutes" defaultValue={durationDefault}>
                {DURATIONS.every(({ value }) => value !== durationDefault) ? (
                  <option value={durationDefault}>{durationDefault} min</option>
                ) : null}
                {DURATIONS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {mode === "edit" ? (
            <Field label="Estado" htmlFor="status">
              <Select
                id="status"
                name="status"
                value={status}
                onChange={(event) => setStatus(event.target.value as AppointmentStatus)}
              >
                {APPOINTMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {APPOINTMENT_STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          {showOutcome ? (
            <Field label="Resultado comercial (opcional)" htmlFor="callOutcome">
              <Select id="callOutcome" name="callOutcome" defaultValue={appointment?.call_outcome ?? ""}>
                <option value="">Sin resultado registrado</option>
                {CALL_OUTCOMES.map((outcome) => <option key={outcome} value={outcome}>{CALL_OUTCOME_LABEL[outcome]}</option>)}
              </Select>
            </Field>
          ) : null}

          {showAdvanceLead ? (
            <div className="rounded-lm-sm border border-lm-line-strong bg-lm-raised p-3">
              <Field label="Cambiar etapa del lead (opcional)" htmlFor="newLeadStatus">
                <Select id="newLeadStatus" name="newLeadStatus" defaultValue="">
                  <option value="">Mantener etapa actual</option>
                  {LEAD_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}

          <Field label="Link de la reunión (opcional)" htmlFor="meetingUrl">
            <Input id="meetingUrl" name="meetingUrl" type="url" defaultValue={appointment?.meeting_url ?? undefined} placeholder="https://meet.google.com/…" />
          </Field>

          <Field label="Notas (opcional)" htmlFor="notes">
            <Textarea id="notes" name="notes" defaultValue={appointment?.notes ?? undefined} />
          </Field>

          {state && !state.ok ? (
            <p role="alert" className="flex items-center gap-1.5 text-[13px] text-lm-danger">
              <XCircle className="size-4" strokeWidth={1.5} />
              {state.message}
            </p>
          ) : null}
          {deleteError ? <p role="alert" className="text-[13px] text-lm-danger">No se pudo eliminar la llamada.</p> : null}

          <div className="flex items-center justify-between gap-2 border-t border-lm-line pt-4">
            {appointment ? (
              <Button type="button" variant="ghost" size="sm" disabled={deleting || pending} onClick={handleDelete}>
                {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" strokeWidth={1.5} />}
                Eliminar
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={pending || deleting}>
                {pending ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" strokeWidth={1.5} />}
                {mode === "edit" ? "Guardar" : "Agendar"}
              </Button>
            </div>
          </div>
        </form>
      </Dialog>
      {confirmDialog}
    </>
  );
}
