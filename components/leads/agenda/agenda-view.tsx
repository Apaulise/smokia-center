"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";

import { AppointmentDialog } from "@/components/leads/agenda/appointment-dialog";
import { AppointmentsList } from "@/components/leads/agenda/appointments-list";
import { CalendarGrid, type CalendarMove } from "@/components/leads/agenda/calendar-grid";
import { IcsExportButton } from "@/components/leads/agenda/ics-export-button";
import { appointmentMember, memberColor } from "@/components/leads/agenda/member-visual";
import { Button } from "@/components/ui/button";
import { PageHeading } from "@/components/ui/page-header";
import { moveAppointment } from "@/lib/leads/actions";
import type { AppointmentStatus, CallType } from "@/lib/leads/appointments";
import { isoDateOf, timeOfDay } from "@/lib/leads/calendar";
import type { AppointmentWithLead } from "@/lib/leads/queries";
import type { TeamMember } from "@/lib/leads/team/queries";
import { cn } from "@/lib/utils";

/** Punto de color del chip (Design System, tabla "Estados del pipeline"): agrupa por temperatura, nunca decorativo. */
const STATUS_DOT: Record<AppointmentStatus, string> = {
  AGENDADA: "bg-lm-info",
  CONFIRMADA: "bg-lm-signal",
  REALIZADA: "bg-lm-success",
  NO_ASISTIO: "bg-lm-smoke-4",
  CANCELADA: "bg-lm-danger",
};

// Funciones de módulo (no inline) para que la grilla pueda memoizar sobre ellas.
const appointmentDay = (appointment: AppointmentWithLead) => isoDateOf(appointment.starts_at);
const appointmentTime = (appointment: AppointmentWithLead) => timeOfDay(appointment.starts_at);

function AppointmentChip({ appointment, members, teamMode }: { appointment: AppointmentWithLead; members: TeamMember[]; teamMode: boolean }) {
  const member = appointmentMember(appointment.owner_id, members);
  return (
    <>
      <span className={cn("mt-0.5 size-1.5 shrink-0 rounded-full", STATUS_DOT[appointment.status])} />
      <span className="truncate text-lm-ink">
        {teamMode && member ? (
          <span className="mr-1 font-medium" style={{ color: memberColor(appointment.owner_id, members) }}>
            {member.name} ·
          </span>
        ) : null}
        <span className="font-mono tabular-nums text-lm-ink-3">{timeOfDay(appointment.starts_at)}</span> {appointment.title}
      </span>
    </>
  );
}

type DialogState =
  | { mode: "create"; defaultStartsAt?: string }
  | { mode: "edit"; appointment: AppointmentWithLead }
  | null;

/** Contenedor con estado de /leads/agenda: coordina el diálogo de turno entre la grilla, la lista y "Nuevo turno". */
export function AgendaView({
  view,
  days,
  currentMonth,
  today,
  appointments,
  leads,
  clients,
  scope,
  members,
  currentUserId,
  initialCreate = false,
  dashboard,
}: {
  view: "mes" | "semana" | "lista";
  days: string[];
  currentMonth?: string;
  today: string;
  appointments: AppointmentWithLead[];
  leads: { id: string; name: string }[];
  clients: { id: string; name: string }[];
  scope: "mine" | "team";
  members: TeamMember[];
  currentUserId: string;
  initialCreate?: boolean;
  dashboard?: {
    filters: ReactNode;
    metrics: ReactNode;
    controls: ReactNode;
    emptyTitle: string;
    emptyDescription: string;
    defaultCallType?: CallType;
  };
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogState>(initialCreate ? { mode: "create" } : null);
  const [, startTransition] = useTransition();
  const teamMode = scope === "team";

  /** Soltar un turno en otro día: conserva la hora. Un arrastre sin hora (de afuera de la grilla) no aplica acá. */
  function handleMove({ id, dateIso, time }: CalendarMove) {
    if (!time) return;
    if (appointments.find((appointment) => appointment.id === id)?.owner_id !== currentUserId) return;
    const newStartsAtIso = new Date(`${dateIso}T${time}:00-03:00`).toISOString();
    startTransition(async () => {
      await moveAppointment(id, newStartsAtIso);
      router.refresh();
    });
  }

  const createButton = (
    <Button type="button" variant="primary" className="h-10" onClick={() => setDialog({ mode: "create" })}>
      <Plus className="size-4" strokeWidth={1.6} aria-hidden />
      {dashboard ? "Agendar llamada" : "Nuevo turno"}
    </Button>
  );
  const list = (
    <AppointmentsList
      appointments={appointments}
      members={members}
      currentUserId={currentUserId}
      teamMode={teamMode}
      emptyTitle={dashboard?.emptyTitle}
      emptyDescription={dashboard?.emptyDescription}
      onEdit={(appointment) => setDialog({ mode: "edit", appointment })}
    />
  );
  const appointmentDialog = dialog ? (
    <AppointmentDialog
      mode={dialog.mode}
      appointment={dialog.mode === "edit" ? dialog.appointment : undefined}
      leads={leads}
      clients={clients}
      defaultStartsAt={dialog.mode === "create" ? dialog.defaultStartsAt : undefined}
      defaultCallType={dashboard?.defaultCallType}
      onClose={() => setDialog(null)}
    />
  ) : null;

  if (dashboard) {
    return (
      <div className="grid min-w-0 grid-cols-1 gap-6">
        <PageHeading title="Llamadas" action={createButton} />
        {dashboard.filters}
        {dashboard.metrics}
        <section aria-labelledby="agenda-de-llamadas" className="grid min-w-0 gap-3">
          {dashboard.controls}
          {list}
        </section>
        {appointmentDialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {teamMode ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-lm-ink-2" aria-label="Miembros del equipo">
            {members.map((member) => (
              <span key={member.ownerId} className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ backgroundColor: memberColor(member.ownerId, members) }} />
                {member.name}{member.ownerId === currentUserId ? " (vos)" : ""}
              </span>
            ))}
          </div>
        ) : <span />}
        <div className="flex flex-wrap items-center gap-2">
          {!teamMode ? <IcsExportButton /> : null}
          {createButton}
        </div>
      </div>

      {view === "lista" ? list : (
        <CalendarGrid
          mode={view}
          days={days}
          items={appointments}
          getDay={appointmentDay}
          getDragTime={appointmentTime}
          renderChip={(appointment) => <AppointmentChip appointment={appointment} members={members} teamMode={teamMode} />}
          currentMonth={currentMonth}
          today={today}
          onCreateAt={(dateIso) => setDialog({ mode: "create", defaultStartsAt: `${dateIso}T09:00` })}
          canDrag={(appointment) => appointment.owner_id === currentUserId}
          canEdit={(appointment) => appointment.owner_id === currentUserId}
          onEdit={(appointment) => setDialog({ mode: "edit", appointment })}
          onMove={handleMove}
        />
      )}

      {appointmentDialog}
    </div>
  );
}
