import type { Database } from "@/lib/supabase/database.types";

export type AppointmentStatus = Database["public"]["Enums"]["appointment_status"];

/** Plan §1.5. */
export const APPOINTMENT_STATUSES: AppointmentStatus[] = [
  "AGENDADA",
  "CONFIRMADA",
  "REALIZADA",
  "NO_ASISTIO",
  "CANCELADA",
];

export const APPOINTMENT_STATUS_LABEL: Record<AppointmentStatus, string> = {
  AGENDADA: "Agendada",
  CONFIRMADA: "Confirmada",
  REALIZADA: "Realizada",
  NO_ASISTIO: "No asistió",
  CANCELADA: "Cancelada",
};

export const CALL_TYPES = ["discovery", "sales", "onboarding"] as const;
export type CallType = (typeof CALL_TYPES)[number];

export const CALL_TYPE_LABEL: Record<CallType, string> = {
  discovery: "Discovery",
  sales: "Venta",
  onboarding: "Onboarding",
};

export const CALL_OUTCOMES = ["won", "follow_up", "lost"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const CALL_OUTCOME_LABEL: Record<CallOutcome, string> = {
  won: "Ganada",
  follow_up: "Seguimiento",
  lost: "Perdida",
};

export function isCallType(value: string | null | undefined): value is CallType {
  return CALL_TYPES.some((type) => type === value);
}

export function isCallOutcome(value: string | null | undefined): value is CallOutcome {
  return CALL_OUTCOMES.some((outcome) => outcome === value);
}

const LOCAL_APPOINTMENT_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

/** Los formularios de agenda usan la misma hora de Buenos Aires que la grilla. */
export function parseAppointmentStartsAt(value: string) {
  return new Date(LOCAL_APPOINTMENT_DATE.test(value) ? `${value}-03:00` : value);
}

