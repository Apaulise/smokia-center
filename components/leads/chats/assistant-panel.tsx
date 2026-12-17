"use client";

import { Sparkles } from "lucide-react";
import { useState, useTransition } from "react";

import { TagChip } from "@/components/leads/chats/tag-chip";
import { Button } from "@/components/ui/button";
import { analyzeChatFollowUp } from "@/lib/chats/assistant-actions";
import { currentAssistant, type AssistantResult } from "@/lib/chats/attention";
import { proposesMeeting } from "@/lib/chats/pilot";
import { describeTag } from "@/lib/chats/tag-view";

const date = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
const actions = { reply: "Responder", follow_up: "Retomar el chat", wait: "Esperar", close: "Dar por cerrado" };
const overrides = new Map();

export type AssistantPanelState = {
  lastMessageAt: string | null;
  review: AssistantResult | null;
  now: number;
  standardWindowOpen: boolean;
  manual: boolean;
  noAgenda: boolean;
};

export function AssistantPanel({
  conversationId, state, onApplyDraft, onReview,
}: {
  conversationId: string;
  state: AssistantPanelState;
  onApplyDraft?: (text: string) => void;
  onReview?: (review: AssistantResult) => void;
}) {
  const [local, setLocal] = useState<AssistantResult | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const review = currentAssistant(local, state.lastMessageAt) ?? currentAssistant(state.review, state.lastMessageAt);
  const nextAt = review?.follow_up_at ? Date.parse(review.follow_up_at) : null;
  const due = nextAt !== null && nextAt <= state.now;
  const blocked = state.manual || (state.noAgenda && proposesMeeting(review?.draft ?? ""));
  const canDraft = Boolean(review?.draft) && state.standardWindowOpen && !blocked;

  function analyze() {
    setError("");
    startTransition(async () => {
      try {
        const result = await analyzeChatFollowUp(conversationId);
        if (!result.ok) return setError(result.message);
        setLocal(result.review);
        onReview?.(result.review);
      } catch {
        setError("Se cortó la conexión con el asistente.");
      }
    });
  }

  return (
    <details className="group mb-2 min-w-0 rounded-lm-sm border border-lm-line bg-lm-ink/5">
      <summary className="flex min-h-9 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5 text-xs text-lm-ink focus-visible:lm-focus [&::-webkit-details-marker]:hidden">
        <Sparkles aria-hidden className="size-3.5 text-lm-signal-text" />
        <span className="font-semibold">Asistente de seguimiento</span>
        {blocked ? <span className="text-lm-signal-text">Revisar el chat</span> : review?.decision ? (
          <span className={due ? "text-lm-signal-text" : "text-lm-ink-2"}>
            {due ? (state.standardWindowOpen ? "Retomar hoy" : "Seguimiento · envío no disponible") : actions[review.decision]}
          </span>
        ) : null}
        <span aria-hidden className="ml-auto text-lm-ink-3 group-open:rotate-180">⌄</span>
      </summary>
      <div className="grid max-h-[36dvh] gap-2 overflow-y-auto overscroll-contain border-t border-lm-line px-2.5 py-2.5">
        {blocked ? (
          <p className="text-sm text-lm-ink-2">El equipo puede responder por texto. Se ocultaron las sugerencias automáticas para este turno.</p>
        ) : review ? (
          <>
            {review.reason ? <p className="text-sm text-lm-ink-2 wrap-anywhere">{review.reason}</p> : null}
            {nextAt !== null ? <p className="text-xs text-lm-ink-2">Recordatorio sugerido · {date.format(nextAt)}</p> : null}
            {review.tags.length ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-lm-ink-3">Etiquetas del asistente</span>
                {review.tags.map((tag) => <TagChip key={tag} view={describeTag(tag, overrides)} />)}
              </div>
            ) : null}
            {canDraft && review.draft ? (
              <div className="grid gap-2">
                <p className="rounded-lm-sm bg-lm-surface p-2.5 text-sm text-lm-ink whitespace-pre-wrap wrap-anywhere">{review.draft}</p>
                {onApplyDraft ? (
                  <Button type="button" className="w-fit" onClick={() => onApplyDraft(review.draft!)}>
                    Usar borrador
                  </Button>
                ) : <p className="text-xs text-lm-ink-2">El campo de respuesta tiene un borrador.</p>}
              </div>
            ) : null}
          </>
        ) : (
          <Button type="button" className="w-fit" disabled={pending} onClick={analyze}>
            {pending ? "Analizando…" : "Analizar este chat"}
          </Button>
        )}
        {error ? <p role="alert" className="text-sm text-lm-danger">{error}</p> : null}
      </div>
    </details>
  );
}
