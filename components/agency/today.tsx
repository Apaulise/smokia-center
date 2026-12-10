import { ArrowUpRight, CalendarClock, ChevronRight, CircleDollarSign, ListTodo, MessageCircle } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { AgencyPanel, AgencyPanelLoading } from "@/components/agency/panel";
import { rankAgencyDms } from "@/lib/agency/today";
import { billingToday, formatBillingAmount, formatBillingDate, getBillingAmounts } from "@/lib/billing/model";
import { listBillingEntries } from "@/lib/billing/queries";
import { listChannelAccounts, listConversations } from "@/lib/chats/queries";
import { argentinaDay, priorityLabels, taskDate } from "@/lib/crm/model";
import { addDaysIso, BUSINESS_TIME_ZONE } from "@/lib/leads/calendar";
import { listUpcomingAppointments } from "@/lib/leads/queries";
import { createClient } from "@/lib/supabase/server";

type ActionRow = { id: string; href: string; title: string; detail: string; badge?: string };
const time = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", timeZone: BUSINESS_TIME_ZONE });

function ActionRows({ rows, empty }: { rows: ActionRow[]; empty: string }) {
  if (!rows.length) return <p className="py-2 text-sm text-lm-ink-2">{empty}</p>;
  return (
    <ul className="divide-y divide-lm-line">
      {rows.map(({ id, href, title, detail, badge }) => (
        <li key={id}>
          <Link href={href} prefetch={false} className="lm-pressable group flex min-h-12 items-center gap-2.5 rounded-lm-sm px-1.5 py-2.5 hover:bg-lm-ink/5 focus-visible:lm-focus">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium wrap-anywhere text-lm-ink">{title}</span>
              <span className="mt-0.5 block text-xs wrap-anywhere text-lm-ink-2">{detail}</span>
            </span>
            {badge ? <span className="max-w-[40%] rounded-full bg-lm-signal-soft px-2 py-1 text-center text-[11px] font-medium text-lm-signal-text">{badge}</span> : null}
            <ChevronRight size={14} aria-hidden className="shrink-0 text-lm-ink-2 group-hover:text-lm-signal-text" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function AgencyToday() {
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
      <Suspense fallback={<AgencyPanelLoading label="DMs prioritarios" />}><PriorityDms /></Suspense>
      <div className="grid min-w-0 gap-4">
        <Suspense fallback={<AgencyPanelLoading label="llamadas" />}><UpcomingCalls /></Suspense>
        <Suspense fallback={<AgencyPanelLoading label="tareas vencidas" />}><OverdueTasks /></Suspense>
        <Suspense fallback={<AgencyPanelLoading label="cobros pendientes" />}><UpcomingReceivables /></Suspense>
      </div>
    </div>
  );
}

async function PriorityDms() {
  const [inbox, channels] = await Promise.all([listConversations(), listChannelAccounts()]);
  const now = new Date();
  const rows = rankAgencyDms(inbox.items, now.getTime());
  const connected = channels.accounts.some(({ channel, status }) => channel === "INSTAGRAM" && status === "ACTIVA");
  return (
    <AgencyPanel title={<><MessageCircle size={17} aria-hidden /> DMs para atender</>} href="/leads/chats?f=por_responder" linkLabel="Abrir bandeja">
      {connected ? (
        <ActionRows rows={rows.slice(0, 8).map((row) => ({
          id: row.id, href: `/leads/chats?c=${row.id}`, title: row.name, badge: row.label,
          detail: row.windowMs === 0 ? "Ventana de respuesta cerrada"
            : row.windowMs < 2 * 3600000 ? "Queda menos de 2 h para responder"
            : row.messageAt ? `Último mensaje entrante · ${time.format(new Date(row.messageAt))}` : "Instagram",
        }))} empty="No hay conversaciones pendientes en la bandeja reciente." />
      ) : <p className="py-2 text-sm text-lm-ink-2">Conectá Instagram en Configuración para ver los próximos DMs.</p>}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-lm-line pt-3">
        <Link href="/leads/chats/atencion" className="inline-flex items-center gap-1 text-xs font-medium text-lm-signal-text hover:underline focus-visible:lm-focus">
          Requiere intervención <ArrowUpRight size={13} aria-hidden />
        </Link>
        <Link href="/leads/embudo?origen=instagram_organico" className="inline-flex items-center gap-1 text-xs font-medium text-lm-signal-text hover:underline focus-visible:lm-focus">
          Oportunidades de Instagram <ArrowUpRight size={13} aria-hidden />
        </Link>
      </div>
    </AgencyPanel>
  );
}

async function UpcomingCalls() {
  const calls = await listUpcomingAppointments(3);
  return (
    <AgencyPanel title={<><CalendarClock size={17} aria-hidden /> Próximas llamadas</>} href="/leads/agenda" linkLabel="Ver llamadas">
      <ActionRows rows={calls.map((call) => ({
        id: call.id, title: call.title, detail: time.format(new Date(call.starts_at)), href: `/leads/agenda#llamada-${call.id}`,
      }))} empty="Todavía no hay llamadas próximas." />
    </AgencyPanel>
  );
}

async function OverdueTasks() {
  const db = await createClient();
  const { data, error } = await db.from("crm_tasks").select("id,title,due_date,priority")
    .neq("status", "done").lt("due_date", argentinaDay()).order("due_date").order("id").limit(4);
  return (
    <AgencyPanel title={<><ListTodo size={17} aria-hidden /> Tareas vencidas</>} href="/leads/seguimiento/tareas" linkLabel="Ver tareas">
      <ActionRows rows={(data ?? []).map(({ id, title, due_date, priority }) => ({
        id, title, detail: due_date ? taskDate(due_date) : "", badge: priorityLabels[priority], href: `/leads/seguimiento/tareas#tarea-${id}`,
      }))} empty={error ? "No se pudieron cargar las tareas." : "No hay tareas vencidas."} />
    </AgencyPanel>
  );
}

async function UpcomingReceivables() {
  const { entries, ready } = await listBillingEntries();
  const today = billingToday();
  const lastDay = addDaysIso(today, 7);
  const rows = entries.flatMap((entry) => {
    const { outstanding } = getBillingAmounts(entry, today);
    return entry.due_on && entry.due_on <= lastDay && outstanding > 0
      ? [{ entry, outstanding, due: entry.due_on }] : [];
  }).sort((a, b) => a.due.localeCompare(b.due));
  return (
    <AgencyPanel title={<><CircleDollarSign size={17} aria-hidden /> Cobros por revisar</>} href="/facturacion?vista=cobros" linkLabel="Ver cobros">
      <ActionRows rows={rows.slice(0, 4).map(({ entry, outstanding, due }) => ({
        id: entry.id, href: `/facturacion?vista=cobros&moneda=${entry.currency}#cobro-${entry.id}`, title: entry.title,
        detail: `${formatBillingAmount(outstanding, entry.currency)} · ${formatBillingDate(due)}`, badge: due < today ? "Vencido" : undefined,
      }))} empty={ready ? "No hay cobros vencidos ni con fecha en los próximos 7 días." : "Los cobros no están disponibles en este entorno."} />
    </AgencyPanel>
  );
}
