"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import { markAppointmentDone, updateAppointmentStatus } from "@/lib/leads/actions";
import {
  APPOINTMENT_STATUSES,
  APPOINTMENT_STATUS_LABEL,
  CALL_OUTCOMES,
  CALL_OUTCOME_LABEL,
  isCallOutcome,
  type AppointmentStatus,
} from "@/lib/leads/appointments";
import type { AppointmentWithLead } from "@/lib/leads/queries";
import { LEAD_STATUSES, STATUS_LABEL, type LeadStatus } from "@/lib/leads/status";
import { cn } from "@/lib/utils";

/**
 * Control de estado inline (lista y chips de mes/semana). Marcar "Realizada"
 * con un lead asociado ofrece avanzar su estado en el mismo paso (Plan §1.5),
 * sin abrir el formulario completo de edición.
 */
export function AppointmentStatusSelect({
  appointment,
  className,
}: {
  appointment: AppointmentWithLead;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState(false);

  function handleChange(next: AppointmentStatus) {
    setError(false);
    if (next === "REALIZADA") {
      setConfirmOpen(true);
      return;
    }
    startTransition(async () => {
      if (await updateAppointmentStatus(appointment.id, next)) router.refresh();
      else setError(true);
    });
  }

  return (
    <div className="grid gap-1">
      <Select
        aria-label={`Estado de ${appointment.title}`}
        className={cn("h-9 w-34 text-xs", className)}
        value={appointment.status}
        disabled={pending}
        onChange={(event) => handleChange(event.target.value as AppointmentStatus)}
      >
        {APPOINTMENT_STATUSES.map((s) => (
          <option key={s} value={s}>
            {APPOINTMENT_STATUS_LABEL[s]}
          </option>
        ))}
      </Select>
      {error ? <p role="alert" className="text-xs text-lm-danger">No se guardó el estado.</p> : null}

      {confirmOpen ? (
        <MarkDoneDialog
          appointment={appointment}
          onClose={() => setConfirmOpen(false)}
        />
      ) : null}
    </div>
  );
}

function MarkDoneDialog({
  appointment,
  onClose,
}: {
  appointment: AppointmentWithLead;
  onClose: () => void;
}) {
  const router = useRouter();
  const [newLeadStatus, setNewLeadStatus] = useState<LeadStatus | "">("");
  const [outcome, setOutcome] = useState(appointment.call_outcome ?? "");
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirm() {
    startTransition(async () => {
      setError(false);
      if (await markAppointmentDone(appointment.id, newLeadStatus || undefined, isCallOutcome(outcome) ? outcome : undefined)) {
        router.refresh();
        onClose();
      } else setError(true);
    });
  }

  return (
    <Dialog open onClose={onClose} title="Marcar llamada como realizada" description={appointment.title}>
      <div className="flex flex-col gap-4">
        <Field label="Resultado comercial (opcional)" htmlFor="completeCallOutcome">
          <Select id="completeCallOutcome" value={outcome} onChange={(event) => setOutcome(event.target.value)}>
            <option value="">Sin resultado registrado</option>
            {CALL_OUTCOMES.map((value) => <option key={value} value={value}>{CALL_OUTCOME_LABEL[value]}</option>)}
          </Select>
        </Field>
        {appointment.leads ? (
          <Field label="Cambiar etapa del lead (opcional)" htmlFor="completeCallLeadStatus">
            <Select id="completeCallLeadStatus" value={newLeadStatus} onChange={(event) => setNewLeadStatus(event.target.value as LeadStatus | "")}>
              <option value="">Mantener etapa actual</option>
              {LEAD_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABEL[status]}</option>)}
            </Select>
          </Field>
        ) : null}
        {error ? <p role="alert" className="text-xs text-lm-danger">No se pudo guardar la llamada.</p> : null}

        <div className="flex justify-end gap-2 border-t border-lm-line pt-4">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" variant="primary" disabled={pending} onClick={confirm}>
            Confirmar
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
