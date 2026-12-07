import { Inbox } from "lucide-react";
import Form from "next/form";

import { AttentionCaseActions } from "@/components/leads/chats/attention-case-actions";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { attentionFilters, attentionTags, type AttentionFilter, type AttentionKind } from "@/lib/chats/attention-case";
import { readAttentionCases } from "@/lib/chats/attention-queue";
import { getTeamDirectory } from "@/lib/leads/team/queries";
import { getCurrentUser } from "@/lib/supabase/server";

export const metadata = { title: "Requiere atención" };

const filterLabels: Record<AttentionFilter, string> = { pendientes: "Pendientes", "sin-responsable": "Sin responsable", mios: "Mis casos", resueltos: "Atendidos" };
const kindLabels: Record<AttentionKind, string> = { meeting: "Posible reunión", review: "Intervención humana", unconfirmed: "Envío sin confirmar" };
const tagLabels = { negocio: "Negocio", agenda: "Agenda", curioso: "Curioso", seguimiento: "Seguimiento" };
const control = "min-h-11 rounded-lm-sm border border-lm-line bg-lm-surface px-3 text-sm text-lm-ink focus-visible:lm-focus";
const root = "/leads/chats/atencion";

export default async function ChatAttentionPage({ searchParams }: PageProps<"/leads/chats/atencion">) {
  const [params, user, directory] = await Promise.all([searchParams, getCurrentUser(), getTeamDirectory().catch(() => [])]);
  if (!user) return null;
  const members = new Map([[user.id, "Vos"], ...directory.filter((m) => m.ownerId !== user.id).map((m) => [m.ownerId, m.name] as const)]);
  const filter = attentionFilters.find((value) => value === params.estado) ?? "pendientes";
  const tag = attentionTags.find((value) => value === params.etiqueta);
  const person = typeof params.usuario === "string" && members.has(params.usuario) && (filter === "pendientes" || filter === "resueltos") ? params.usuario : undefined;
  const pageNumber = typeof params.pagina === "string" && /^\d{1,5}$/.test(params.pagina) ? Math.max(1, Number(params.pagina)) : 1;
  const { cases, error, hasMore } = await readAttentionCases(user.id, filter, tag, person, (pageNumber - 1) * 30);
  const memberLabel = (id: string) => members.get(id) ?? "Otro integrante";
  const pageLink = (number: number) => {
    const query = new URLSearchParams({ estado: filter, pagina: String(number) });
    if (tag) query.set("etiqueta", tag);
    if (person) query.set("usuario", person);
    return `${root}?${query}`;
  };

  return <>
    <HeaderBar breadcrumb="Gestor de Leads / Chats / Requiere atención" />
    <div className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <PageHeading title="Requiere atención" description="Conversaciones de Instagram que el agente derivó al equipo."
        action={<div className="flex flex-wrap gap-2"><ButtonLink href="/leads/chats/evaluaciones">Evaluar agente</ButtonLink>
          <ButtonLink href="/leads/chats" variant="ghost">Volver a Chats</ButtonLink></div>} />
      <Form action={root} key={`${filter}/${tag ?? ""}/${person ?? ""}`} className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs text-lm-ink-2">Estado
          <select className={control} name="estado" defaultValue={filter}>
            {attentionFilters.map((value) => <option key={value} value={value}>{filterLabels[value]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-lm-ink-2">Etiqueta
          <select className={control} name="etiqueta" defaultValue={tag ?? ""}>
            <option value="">Todas</option>
            {attentionTags.map((value) => <option key={value} value={value}>{tagLabels[value]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-lm-ink-2">Usuario del CRM
          <select className={control} name="usuario" defaultValue={person ?? ""}>
            <option value="">Todos</option>
            {[...members].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <Button type="submit" className="min-h-11">Filtrar</Button>
      </Form>
      {error ? <EmptyState icon={<Inbox className="size-5" />} title="No se pudo cargar la cola"
        description={error.code === "PGRST205" || error.code === "42P01" ? "Falta aplicar la migración de Requiere atención en este entorno." : "Volvé a abrir la bandeja para reintentar."}
        action={<ButtonLink href={root}>Actualizar</ButtonLink>} /> : null}
      {!error && !cases.length ? <EmptyState icon={<Inbox className="size-5" />} title="No hay casos para mostrar"
        description={filter === "resueltos" ? "Los casos atendidos aparecerán acá con el usuario que los resolvió." : "Cuando el agente necesite que alguien intervenga, la conversación aparecerá acá."} /> : null}
      <div className="grid gap-3">
        {cases.map((item) => <article key={item.id} className="min-w-0 space-y-3 rounded-lm-lg border border-lm-line bg-lm-surface p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="min-w-0 break-words text-base font-semibold">
              {item.conversation.participant_name || item.conversation.participant_handle || "Contacto de Instagram"}
            </h2>
            <span className="text-xs font-medium text-lm-signal-text">{kindLabels[item.kind]}</span>
          </div>
          <p className="text-xs text-lm-ink-2">
            {item.resolved_at ? `Atendido por ${item.resolved_by ? memberLabel(item.resolved_by) : "el equipo"}`
              : item.claimed_by ? `Responsable · ${memberLabel(item.claimed_by)}` : "Sin responsable"}
            {item.tags.length ? ` · ${item.tags.map((value) => tagLabels[value as keyof typeof tagLabels] ?? value).join(" · ")}` : ""}
          </p>
          <p className="break-words text-sm text-lm-ink">{item.reason}</p>
          {item.source_message && !item.source_message.deleted ? (
            <blockquote className="break-words rounded-lm-sm border-l-2 border-lm-line bg-lm-raised px-3 py-2 text-sm text-lm-ink-2">
              {item.source_message.body || "Mensaje sin texto"}
            </blockquote>
          ) : null}
          {item.draft ? <div className="space-y-1">
            <p className="text-xs font-medium text-lm-ink-2">Borrador del agente</p>
            <p className="whitespace-pre-wrap break-words text-sm" id={`draft-${item.id}`}>{item.draft}</p>
          </div> : null}
          <AttentionCaseActions id={item.id} chatId={item.conversation_id} hasDraft={Boolean(item.draft)}
            status={item.resolved_at ? "resolved" : item.claimed_by === user.id ? "mine" : item.claimed_by ? "assigned" : "free"} />
        </article>)}
      </div>
      {pageNumber > 1 || hasMore ? <nav aria-label="Páginas de casos" className="flex items-center gap-3">
        {pageNumber > 1 ? <ButtonLink href={pageLink(pageNumber - 1)}>Anterior</ButtonLink> : null}
        <span className="text-sm text-lm-ink-2">Página {pageNumber}</span>
        {hasMore ? <ButtonLink href={pageLink(pageNumber + 1)}>Siguiente</ButtonLink> : null}
      </nav> : null}
    </div>
  </>;
}
