"use client";

import { CalendarClock, Link as LinkIcon, Pencil } from "lucide-react";
import Link from "next/link";

import { AppointmentStatusSelect } from "@/components/leads/agenda/appointment-status-select";
import { appointmentMember, memberColor } from "@/components/leads/agenda/member-visual";
import { IconButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import type { AppointmentWithLead } from "@/lib/leads/queries";
import {
  APPOINTMENT_STATUS_LABEL,
  CALL_OUTCOME_LABEL,
  CALL_TYPE_LABEL,
  isCallOutcome,
  isCallType,
} from "@/lib/leads/appointments";
import { BUSINESS_TIME_ZONE, timeOfDay } from "@/lib/leads/calendar";
import type { TeamMember } from "@/lib/leads/team/queries";

const formatDate = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: BUSINESS_TIME_ZONE });

export function AppointmentsList({
  appointments,
  members,
  currentUserId,
  teamMode,
  onEdit,
  emptyTitle = "No hay turnos próximos",
  emptyDescription = "Agendá una reunión desde acá o desde la ficha de un lead.",
}: {
  appointments: AppointmentWithLead[];
  members: TeamMember[];
  currentUserId: string;
  teamMode: boolean;
  onEdit: (appointment: AppointmentWithLead) => void;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (appointments.length === 0) {
    return (
      <EmptyState
        icon={<CalendarClock className="size-5" strokeWidth={1.5} />}
        title={emptyTitle}
        description={emptyDescription}
      />
    );
  }

  return (
    <ul className="lm-glass-soft flex flex-col divide-y divide-lm-line rounded-lm-lg border">
      {appointments.map((appt) => {
        const member = appointmentMember(appt.owner_id, members);
        const own = appt.owner_id === currentUserId;
        const reference = appt.crm_clients ?? appt.leads;
        const referenceHref = appt.crm_clients
          ? `/leads/clientes/${appt.crm_clients.id}#llamada-${appt.id}`
          : appt.leads && own ? `/leads/${appt.leads.id}#reuniones` : null;
        const outcome = isCallOutcome(appt.call_outcome) && CALL_OUTCOME_LABEL[appt.call_outcome];
        return (
          <li key={appt.id} id={`llamada-${appt.id}`} className="grid min-w-0 scroll-mt-24 grid-cols-[3.4rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[4rem_minmax(0,1fr)_auto] sm:gap-x-4">
            <time dateTime={appt.starts_at} className="grid gap-0.5 whitespace-nowrap text-xs tabular-nums text-lm-ink-3">
              <span className="font-medium text-lm-ink-2">{formatDate.format(new Date(appt.starts_at))}</span>
              <span className="font-mono">{timeOfDay(appt.starts_at)}</span>
            </time>
            <div className="min-w-0">
              <p className="wrap-anywhere text-[13px] font-semibold text-lm-ink">{appt.title}</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-lm-ink-3">
                <span>{isCallType(appt.call_type) ? CALL_TYPE_LABEL[appt.call_type] : "Sin tipo"}</span>
                {outcome ? <span className="text-lm-ink-2">{outcome}</span> : null}
                {reference && referenceHref ? (
                  <Link href={referenceHref} className="wrap-anywhere text-lm-signal-text hover:underline">{reference.name}</Link>
                ) : reference ? <span className="wrap-anywhere">{reference.name}</span> : null}
                {teamMode && member ? (
                  <span className="inline-flex items-center gap-1.5" style={{ color: memberColor(appt.owner_id, members) }}>
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" /> {member.name}{own ? " (vos)" : ""}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3 sm:justify-end">
              {own ? <AppointmentStatusSelect appointment={appt} /> : (
                <span className="rounded-lm-sm border border-lm-line px-2.5 py-1.5 text-xs text-lm-ink-2">
                  {APPOINTMENT_STATUS_LABEL[appt.status]}
                </span>
              )}
              {appt.meeting_url ? (
                <a href={appt.meeting_url} target="_blank" rel="noreferrer"
                  className="flex size-9 items-center justify-center rounded-full bg-lm-ink/6 text-lm-ink-2 hover:bg-lm-ink/12 focus-visible:lm-focus"
                  aria-label={`Abrir enlace de ${appt.title}`}>
                  <LinkIcon className="size-3.5" strokeWidth={1.5} aria-hidden />
                </a>
              ) : null}
              {own ? (
                <IconButton onClick={() => onEdit(appt)} aria-label={`Editar ${appt.title}`} className="size-9">
                  <Pencil className="size-3.5" strokeWidth={1.5} aria-hidden />
                </IconButton>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
