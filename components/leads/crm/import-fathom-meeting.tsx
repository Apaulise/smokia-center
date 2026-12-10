"use client";

import { useState, useTransition } from "react";
import { Download } from "lucide-react";

import { CrmPicker } from "@/components/leads/crm/picker";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { importFathomMeeting, loadFathomMeetings } from "@/lib/fathom/actions";
import { callLabel, matchesCall, meetingStages, type ContextCall, type MeetingChoice, type MeetingContext } from "@/lib/fathom/model";
import { isCallType, type CallType } from "@/lib/leads/appointments";

const formatDate = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires",
});

const stageForCall: Record<CallType, (typeof meetingStages)[number]["value"]> = {
  discovery: "diagnosis", sales: "sale", onboarding: "onboarding",
};

export function ImportFathomMeeting({ context, imported, calls = [], fixedCall }: {
  context: MeetingContext;
  imported: string[];
  calls?: ContextCall[];
  fixedCall?: ContextCall;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [choices, setChoices] = useState<MeetingChoice[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [stage, setStage] = useState("");
  const [callId, setCallId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = choices.find((choice) => choice.id === selectedId);
  const available = choices.filter(({ id }) => !imported.includes(id));
  const recommendedMeetings = fixedCall ? available.filter((meeting) => matchesCall(meeting, fixedCall)) : [];
  const recommendedMeeting = recommendedMeetings.length === 1 ? recommendedMeetings[0].id : null;
  const options = available.map(({ id, title, at }) => ({
    value: id, label: `${title} · ${formatDate.format(new Date(at))}`,
    group: id === recommendedMeeting ? "Posible coincidencia" : undefined,
  })).sort((a, b) => Number(Boolean(b.group)) - Number(Boolean(a.group)));
  const recommendedCalls = selected && !fixedCall ? calls.filter((call) => matchesCall(selected, call)) : [];
  const recommendedCall = recommendedCalls.length === 1 ? recommendedCalls[0].id : null;

  function chooseCall(id: string) {
    setCallId(id);
    const type = calls.find((call) => call.id === id)?.call_type;
    if (!stage && isCallType(type)) setStage(stageForCall[type]);
  }

  function load(cursor: string | null) {
    setError("");
    startTransition(async () => {
      try {
        const result = await loadFathomMeetings(context, cursor);
        if (!result.ok) return setError(result.message);
        setChoices((previous) => cursor
          ? [...previous, ...result.meetings.filter(({ id }) => !previous.some((choice) => choice.id === id))]
          : result.meetings);
        setNext(result.next);
      } catch {
        setError("No se pudo cargar la lista de reuniones.");
      }
    });
  }

  function save() {
    if (!selected || !stage || pending) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await importFathomMeeting(context, {
          id: selected.id, cursor: selected.cursor, stage, appointmentId: fixedCall?.id ?? (callId || null),
        });
        if (!result.ok) return setError(result.message);
        setNotice(result.message);
        setOpen(false);
      } catch {
        setError("No se pudo guardar la minuta. Probá de nuevo.");
      }
    });
  }

  return (
    <>
      <Button type="button" className="min-h-11 sm:min-h-8" onClick={() => {
        setChoices([]);
        setNext(null);
        setSelectedId("");
        setStage(isCallType(fixedCall?.call_type) ? stageForCall[fixedCall.call_type] : "");
        setCallId("");
        setNotice("");
        setOpen(true);
        load(null);
      }}>
        <Download className="size-4" />
        {fixedCall ? "Importar minuta" : "Importar de Fathom"}
      </Button>
      {notice ? <span role="status" className="text-xs text-lm-success">{notice}</span> : null}
      <Dialog open={open} title="Importar minuta" description={fixedCall
        ? callLabel(fixedCall)
        : "La minuta será visible para quienes tengan acceso a la ficha."}
        onClose={() => { if (!pending) setOpen(false); }}>
        <form method="post" className="grid gap-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
          {pending ? <p role="status" className="text-sm text-lm-ink-2">Consultando Fathom…</p> : null}
          {error ? <p role="alert" className="text-sm text-lm-danger">{error}</p> : null}
          {options.length ? (
            <CrmPicker label="Reunión de Fathom" options={options} value={selectedId} onChange={setSelectedId} disabled={pending} />
          ) : !pending && !error ? (
            <p className="text-sm text-lm-ink-2">No hay reuniones nuevas en esta página.</p>
          ) : null}
          {next ? <Button type="button" variant="ghost" disabled={pending} onClick={() => load(next)}>Ver reuniones anteriores</Button> : null}
          {error && !choices.length && !next ? (
            <Button type="button" disabled={pending} onClick={() => load(null)}>Reintentar</Button>
          ) : null}
          {!fixedCall && options.length > 0 && calls.length > 0 ? (
            <CrmPicker label="Llamada vinculada" value={callId} onChange={chooseCall} disabled={pending} options={[
              { value: "", label: "Sin vincular a una llamada" },
              ...calls.map((call) => ({
                value: call.id,
                label: `${callLabel(call)}${call.id === recommendedCall ? " · Posible coincidencia" : ""}`,
              })),
            ]} />
          ) : null}
          {options.length ? (
            <fieldset className="flex flex-wrap gap-2.5" disabled={pending}>
              <legend className="mb-2 text-sm font-medium text-lm-ink">Tipo de llamada</legend>
              {meetingStages.map(({ value, label }) => (
                <label key={value} className="flex min-h-11 items-center gap-2 rounded-lm-sm border border-lm-line px-3 text-sm text-lm-ink">
                  <input type="radio" name="stage" value={value} checked={stage === value}
                    onChange={() => setStage(value)} className="accent-lm-signal" />
                  {label}
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" disabled={pending || !selected || !stage}>Importar minuta</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
