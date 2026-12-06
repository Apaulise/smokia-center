"use client";

import { ArrowLeft, FlaskConical, RefreshCw, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { TagChip } from "@/components/leads/chats/tag-chip";
import { PilotTrainingPanel } from "@/components/leads/chats/pilot-training-panel";
import { Button } from "@/components/ui/button";
import { CHAT_PILOT_REVIEW_PATH, PILOT_CONTEXT_QUESTION, evaluatePilotChat, pilotContextGap, pilotRevision, pilotTrialCanReview, type PilotAction, type PilotReview } from "@/lib/chats/pilot";
import type { PilotConversation, PilotMessage } from "@/lib/chats/pilot-data";
import type { PilotHubStatus } from "@/lib/chats/pilot-hub";
import { describeTag } from "@/lib/chats/tag-view";
import type { PilotFeedback } from "@/lib/chats/pilot-training";
import { replyWindow, windowLabel } from "@/lib/chats/window";

const actions: Record<PilotAction, string> = {
  handoff: "Atender", reply: "Responder consulta", review: "Revisar contexto", follow_up: "Retomar", scheduled: "Seguimiento programado", wait: "Esperar", close: "Cerrado",
};
const format = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
const labels = new Map();
const chatName = (chat: PilotConversation) => chat.participant_name || chat.participant_handle || "Contacto de Instagram";

function Tags({ values }: { values: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {Array.from(new Set(values)).map((tag) => <TagChip key={tag} view={describeTag(tag, labels)} />)}
    </div>
  );
}

export function ChatPilot({ account, conversations, selected, trialEnabled, hub, messages, resource, feedback, history, readError, refreshedAt }: {
  account: string;
  conversations: PilotConversation[];
  selected: PilotConversation | null;
  trialEnabled: boolean;
  hub: PilotHubStatus | null;
  messages: PilotMessage[];
  resource: string | null;
  feedback: PilotFeedback[];
  history: { replies: number; conversations: number; examples: number } | null;
  readError: boolean;
  refreshedAt: number;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "priority" | "review" | "trained">("all");
  const [reviews, setReviews] = useState<Record<string, PilotReview>>({});
  const [error, setError] = useState<{ id: string; message: string }>();
  const [pending, startAnalysis] = useTransition();
  const [refreshing, startRefresh] = useTransition();
  const attemptedTrial = useRef<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [router]);

  const feedbackByChat = new Map(feedback.map((record) => [record.chatId, record]));
  const contextGap = pilotContextGap(messages, Boolean(resource));
  const activeRevision = selected ? pilotRevision(selected) : null;
  function evaluate(chat: PilotConversation) {
    const saved = feedbackByChat.get(chat.id);
    const human = saved?.revision === pilotRevision(chat) ? saved : undefined;
    const background = chat.id === selected?.id ? hub?.review : null;
    const agent = evaluatePilotChat(chat, background ?? reviews[chat.id] ?? null, undefined, refreshedAt);
    if (human) {
      const tags = [...(human.intent ? [human.intent] : []), ...(human.agenda ? ["agenda"] : [])];
      const score = evaluatePilotChat(chat, { revision: human.revision, decision: human.decision, reason: human.note, draft: human.draft, tags }, human.intent, refreshedAt);
      return { ...score, review: agent.review, human };
    }
    if (chat.id === selected?.id && contextGap && !agent.review) return { ...agent, action: "review" as const, human };
    return { ...agent, human };
  }

  const analyze = useCallback((chatId: string, revision: string, automatic = false) => {
    setError(undefined);
    startAnalysis(async () => {
      try {
        const response = await fetch(CHAT_PILOT_REVIEW_PATH, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: chatId, revision, automatic }),
        });
        const result = await response.json() as { message?: string; review?: PilotReview };
        if (!response.ok || !result.review) {
          setError({ id: chatId, message: result.message ?? "No se pudo analizar el chat." });
          if (response.status === 409) router.refresh();
          return;
        }
        const review = result.review;
        setReviews((previous) => ({ ...previous, [chatId]: review }));
      } catch {
        setError({ id: chatId, message: "Se cortó la conexión con el análisis." });
      }
    });
  }, [router, startAnalysis]);

  const selectedId = selected?.id;
  const trialReady = Boolean(!hub && trialEnabled && selected && pilotTrialCanReview(selected, messages.at(-1), refreshedAt));
  useEffect(() => {
    if (!trialReady || !activeRevision || !selectedId || pending || activeRevision === attemptedTrial.current) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") {
        attemptedTrial.current = activeRevision;
        analyze(selectedId, activeRevision, true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeRevision, analyze, pending, selectedId, trialReady, refreshedAt]);

  const items = conversations.map((chat) => ({ chat, score: evaluate(chat) }));
  const priority = items.filter(({ score }) => score.action === "handoff" || score.action === "follow_up");
  const reviewCount = items.filter(({ score }) => score.action === "review" || score.action === "reply").length;
  const trainedCount = items.filter(({ score }) => score.human).length;
  const term = search.trim().toLowerCase();
  const visible = (filter === "priority" ? priority : items).filter(({ chat, score }) => {
    if (filter === "review" && score.action !== "review" && score.action !== "reply") return false;
    if (filter === "trained" && !score.human) return false;
    return !term || `${chatName(chat)} ${chat.participant_handle ?? ""} ${score.tags.join(" ")}`.toLowerCase().includes(term);
  });
  const score = selected ? evaluate(selected) : null;
  const messageWindow = replyWindow(selected?.last_inbound_at, refreshedAt);

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1500px] flex-col gap-4 px-4 py-5 text-lm-ink sm:px-6 lg:h-dvh">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-semibold"><FlaskConical className="size-5 text-lm-signal-text" aria-hidden /> Piloto de Instagram</h1>
          <p className="mt-1 text-sm text-lm-ink-2">@{account} · Entrenamiento supervisado · {feedback.length} casos guardados</p>
          <p className="mt-1 text-xs text-lm-ink-2">{history
            ? `${history.replies} respuestas humanas verificadas en ${history.conversations} chats · ${history.examples} ejemplos con contexto`
            : "El historial de respuestas humanas no está disponible."}</p>
        </div>
        <Button type="button" disabled={refreshing} onClick={() => startRefresh(() => router.refresh())}>
          <RefreshCw className="size-4" aria-hidden /> {refreshing ? "Actualizando…" : "Actualizar"}
        </Button>
      </header>
      {readError ? <p className="text-sm text-lm-danger" role="alert">La última lectura quedó incompleta. Probá actualizar.</p> : null}
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(17rem,0.9fr)_minmax(0,2fr)]">
        <section className={`min-w-0 flex-col overflow-hidden rounded-lm-xl border border-lm-line bg-lm-surface ${selected ? "hidden lg:flex" : "flex"}`} aria-label="Bandeja de Instagram">
          <div className="grid gap-3 border-b border-lm-line p-3">
            <label className="flex min-h-10 items-center gap-2 rounded-lm-sm border border-lm-line px-2.5 focus-within:border-lm-signal">
              <Search className="size-4 text-lm-ink-3" aria-hidden />
              <input aria-label="Buscar chats o etiquetas" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar chats o etiquetas" className="min-w-0 flex-1 bg-transparent py-2 text-base text-lm-ink outline-none placeholder:text-lm-ink-2 sm:text-sm" />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {([["all", "Todos", items.length], ["priority", "Para atender", priority.length], ["review", "Por revisar", reviewCount], ["trained", "Entrenados", trainedCount]] as const).map(([key, label, count]) => (
                <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={key === filter}
                  className={`min-h-9 rounded-lm-sm border border-lm-line px-2 text-xs focus-visible:lm-focus ${key === filter ? "bg-lm-ink/10 text-lm-ink" : "text-lm-ink-2 hover:bg-lm-ink/5"}`}>
                  {label} <span className="tabular-nums">{count}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 overflow-y-auto">
            {visible.length ? visible.map(({ chat, score: itemScore }) => (
              <Link key={chat.id} href={`?c=${chat.id}`} prefetch={false}
                aria-current={chat.id === selected?.id ? "page" : undefined}
                className={`grid min-w-0 gap-1 border-b border-lm-line px-3 py-3 focus-visible:lm-focus ${chat.id === selected?.id ? "bg-lm-ink/10" : "hover:bg-lm-ink/5"}`}>
                <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-semibold">
                  <span className="min-w-0 truncate">{chatName(chat)}</span>
                  <span className="text-xs font-normal text-lm-ink-2">{actions[itemScore.action]}</span>
                </span>
                <span className="truncate text-sm text-lm-ink-2">{chat.last_message_preview || "Mensaje sin vista previa"}</span>
                <Tags values={itemScore.tags} />
              </Link>
            )) : <p className="p-4 text-sm text-lm-ink-2">No hay chats para este filtro.</p>}
          </div>
        </section>

        {selected && score && activeRevision ? (
          <section className="flex min-h-0 min-w-0 flex-col rounded-lm-xl border border-lm-line bg-lm-surface" aria-label="Conversación">
            <header className="flex min-w-0 items-center gap-2 border-b border-lm-line p-3">
              <Link href="/leads/chats" prefetch={false} aria-label="Volver a la bandeja" className="grid size-10 shrink-0 place-items-center rounded-lm-sm border border-lm-line lg:hidden"><ArrowLeft className="size-4" /></Link>
              <div className="min-w-0">
                <h2 className="truncate font-semibold">{chatName(selected)}</h2>
                <p className="text-xs text-lm-ink-2">{windowLabel(messageWindow)}</p>
              </div>
            </header>
            <div className="grid min-h-0 gap-4 overflow-y-auto p-3 sm:p-4 lg:overscroll-contain">
              <div className="grid gap-3 rounded-lm-lg border border-lm-line bg-lm-ink/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">{actions[score.action]}</h3>
                    <p className="text-xs text-lm-ink-2">{score.human ? "Validación humana" : score.source === "agent" ? "Evaluación de DeepSeek" : "Reglas del CRM"}</p>
                  </div>
                  {!hub ? <Button type="button" disabled={pending} onClick={() => analyze(selected.id, activeRevision)}>
                    {pending ? "Analizando…" : score.review ? "Volver a analizar" : "Analizar con DeepSeek"}
                  </Button> : null}
                </div>
                {trialEnabled ? (
                  <div className="grid gap-1 rounded-lm-sm border border-lm-line p-2.5 text-sm" aria-live="polite">
                    <p className="font-medium">{hub ? "ALTAB AI Hub · prueba automática en segundo plano" : "Prueba automática · solo este chat"}</p>
                    {score.review?.meetingEvidence ? (
                      <>
                        <p className="font-medium text-lm-signal-text">Aviso de prueba · Posible reunión</p>
                        <p className="text-lm-ink-2">“{score.review.meetingEvidence}”</p>
                      </>
                    ) : <p className="text-lm-ink-2">{hub?.review?.delivery === "sent" ? "Última respuesta automática enviada."
                      : score.review?.delivery === "handoff" || score.review?.delivery === "waiting_for_team" ? "Conversación a cargo del equipo."
                      : score.review?.delivery === "delivery_unconfirmed" ? "Zernio no confirmó el envío. Revisá el historial."
                      : hub?.status === "unavailable" ? "El Hub local no está disponible."
                      : hub?.status === "failed" ? "El último análisis del Hub falló. Consultá la tarea en el Hub."
                      : pending || hub?.status === "running" || hub?.status === "queued" ? "Analizando el último DM…"
                      : score.review ? "Evaluado · sin señal suficiente para avisar al equipo."
                      : trialReady ? "Listo para analizar el último DM." : "Esperando una respuesta del contacto dentro de la ventana de Instagram."}</p>}
                  </div>
                ) : null}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="grid content-start gap-1">
                    <p className="text-xs font-medium text-lm-ink-2">Señales de Zernio</p>
                    {selected.tags.length ? <Tags values={selected.tags} /> : <p className="text-sm text-lm-ink-3">Sin etiquetas</p>}
                  </div>
                  <div className="grid content-start gap-1">
                    <p className="text-xs font-medium text-lm-ink-2">Clasificación del CRM</p>
                    {score.tags.length ? <Tags values={score.tags} /> : <p className="text-sm text-lm-ink-3">Sin clasificar</p>}
                  </div>
                </div>
                {resource ? <p className="text-sm text-lm-ink-2">Recurso vinculado · {resource}</p> : null}
                {contextGap ? <p className="text-sm text-lm-ink-2">El mensaje anterior salió sin texto visible y no hay un recurso vinculado. Confirmá qué quedó pendiente.</p> : null}
                {score.followUpAt ? <p className="text-sm text-lm-ink-2">Próximo contacto · {format.format(new Date(score.followUpAt))}</p> : null}
                {score.review?.reason ? <p className="text-sm text-lm-ink-2">{score.review.reason}</p> : null}
                {score.review?.criteriaUsed ? <p className="text-xs text-lm-ink-2">Criterios de entrenamiento consultados · {score.review.criteriaUsed}</p> : null}
                {score.review?.historyStyleSampleSize ? <p className="text-xs text-lm-ink-2">Referencia de estilo · {score.review.historyStyleSampleSize} respuestas del equipo</p> : null}
                {score.review?.historyExamplesUsed ? <p className="text-xs text-lm-ink-2">Ejemplos de respuestas del equipo consultados · {score.review.historyExamplesUsed}</p> : null}
                {score.review?.draft && score.review.delivery !== "sent" && messageWindow.state === "open" && score.review.decision !== "wait" && score.review.decision !== "close" ? (
                  <div className="rounded-lm-sm border border-lm-line bg-lm-surface p-2.5 text-sm">
                    <p className="mb-1 text-xs font-medium text-lm-ink-2">Borrador para revisar</p>
                    <p className="whitespace-pre-wrap wrap-anywhere">{score.review.draft}</p>
                  </div>
                ) : null}
                {error?.id === selected.id ? <p role="alert" className="text-sm text-lm-danger">{error.message}</p> : null}
                <PilotTrainingPanel
                  key={JSON.stringify([selected.id, activeRevision, score.human?.savedAt, score.review?.reason])}
                  id={selected.id}
                  revision={activeRevision}
                  review={score.review}
                  saved={score.human}
                  fallback={{
                    intent: score.intent, agenda: score.agenda,
                    decision: score.review?.decision ?? (score.action === "handoff" ? "reply" : score.action === "scheduled" ? "follow_up" : score.action),
                    draft: score.review?.draft ?? (contextGap && messages.at(-1)?.body?.trim() ? PILOT_CONTEXT_QUESTION : ""),
                  }}
                  onSaved={() => router.refresh()}
                />
              </div>
              <div className="flex flex-col gap-2" aria-label="Historial del chat">
                {messages.length ? messages.map((message) => (
                  <div key={message.id} className={`max-w-[88%] rounded-lm-md px-3 py-2 text-sm ${message.direction === "OUT" ? "self-end bg-lm-signal/15" : "self-start bg-lm-ink/5"}`}>
                    <p className="whitespace-pre-wrap wrap-anywhere">{message.body || (message.attachmentTypes.includes("template") ? "Plantilla sin texto disponible" : message.attachmentTypes.length ? "Adjunto sin transcripción" : "Mensaje sin texto")}</p>
                    <p className="mt-1 text-xs text-lm-ink-3">{format.format(new Date(message.occurred_at))} · {message.direction === "IN" ? "Contacto" : message.origin === "AUTOMATIZACION" ? "Automatización" : "Enviado"}</p>
                  </div>
                )) : <p className="text-sm text-lm-ink-2">Todavía no hay mensajes disponibles.</p>}
              </div>
            </div>
          </section>
        ) : <p className="hidden place-items-center rounded-lm-xl border border-lm-line text-sm text-lm-ink-2 lg:grid">Elegí una conversación para comparar las etiquetas.</p>}
      </div>
    </div>
  );
}
