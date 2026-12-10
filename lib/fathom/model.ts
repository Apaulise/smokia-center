import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";

export const meetingStages = [
  { value: "diagnosis", label: "Diagnóstico" },
  { value: "sale", label: "Venta" },
  { value: "onboarding", label: "Onboarding" },
] as const;

export const meetingStage = z.enum(["diagnosis", "sale", "onboarding"]);
export const recordingId = z.string().regex(/^[1-9][0-9]{0,15}$/);
export const meetingContext = z.object({ kind: z.enum(["lead", "client"]), id: z.uuid() });
export type MeetingContext = z.infer<typeof meetingContext>;

export const meetingActionItems = z.array(z.object({
  description: z.string(),
  completed: z.boolean(),
}));

const summary = z.object({ markdown_formatted: z.string().nullish() });
export const summaryResponse = z.object({ summary: summary.nullish() });

export const fathomPage = z.object({
  items: z.array(z.object({
    recording_id: z.number().int().positive().transform(String).pipe(recordingId),
    title: z.string().nullish(),
    meeting_title: z.string().nullish(),
    created_at: z.iso.datetime({ offset: true }),
    scheduled_start_time: z.iso.datetime({ offset: true }).nullish(),
    recording_start_time: z.iso.datetime({ offset: true }).nullish(),
    url: z.string().nullish(),
    default_summary: summary.nullish(),
    action_items: meetingActionItems.nullish(),
  })),
  next_cursor: z.string().nullish(),
});

export type FathomMeeting = z.infer<typeof fathomPage>["items"][number];
export type MeetingChoice = { id: string; title: string; at: string; matchAt: string | null; cursor: string | null };
export type ContextCall = Database["public"]["Functions"]["crm_context_calls"]["Returns"][number];

const callDate = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires",
});

export function callLabel({ title, starts_at }: Pick<ContextCall, "title" | "starts_at">) {
  return `${title} · ${callDate.format(new Date(starts_at))}`;
}

const titleKey = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .trim().replace(/\s+/g, " ").toLocaleLowerCase("es-AR");

export function matchesCall(meeting: Pick<MeetingChoice, "title" | "matchAt">, call: Pick<ContextCall, "title" | "starts_at" | "status">) {
  if (!meeting.matchAt || call.status === "CANCELADA" || call.status === "NO_ASISTIO") return false;
  return titleKey(meeting.title) === titleKey(call.title)
    && Math.abs(Date.parse(meeting.matchAt) - Date.parse(call.starts_at)) <= 15 * 60_000;
}

export function meetingChoice(meeting: FathomMeeting, cursor: string | null): MeetingChoice {
  return {
    id: meeting.recording_id,
    title: (meeting.meeting_title?.trim() || meeting.title?.trim() || "Reunión de Fathom").slice(0, 300),
    at: meeting.recording_start_time ?? meeting.created_at,
    matchAt: meeting.scheduled_start_time ?? meeting.recording_start_time ?? null,
    cursor,
  };
}

export function fathomLink(value: string | null | undefined) {
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      && ["fathom.video", "app.fathom.video", "fathom.ai", "app.fathom.ai"].includes(url.host)
      ? url.href
      : null;
  } catch {
    return null;
  }
}
