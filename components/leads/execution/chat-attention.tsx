import { TagChip } from "@/components/leads/chats/tag-chip";
import { ButtonLink } from "@/components/ui/button";
import { Panel, Section } from "@/components/ui/section";
import type { AttentionPeriod } from "@/lib/chats/attention";
import { getChatAttention } from "@/lib/chats/attention-queries";
import { describeTag } from "@/lib/chats/tag-view";

const categories = ["negocio", "agenda", "curioso", "seguimiento"] as const;
const noOverrides = new Map();
const number = new Intl.NumberFormat("es-AR");

export async function ChatAttention({ period, member }: { period: AttentionPeriod; member?: string }) {
  const { rows, missing, error } = await getChatAttention(period);
  const selected = rows.find((row) => row.user_id === member);
  const base = `/leads/objetivo?period=${period}`;

  return (
    <Section title="Atención de Instagram" description="Respuestas enviadas desde el CRM. Cada hilo atendido cuenta una vez por usuario y puede tener varias etiquetas vigentes.">
      {error ? (
        <p className="text-sm text-lm-ink-2">{missing ? "Falta aplicar la migración de atención de Chats." : "No se pudieron cargar las métricas de Chats."}</p>
      ) : (
        <>
          {rows.length > 1 ? (
            <nav aria-label="Usuario del CRM" className="flex flex-wrap gap-2">
              <ButtonLink href={base} variant={selected ? "ghost" : "secondary"} aria-current={selected ? undefined : "page"}>Todos</ButtonLink>
              {rows.map(({ user_id, name }) => (
                <ButtonLink key={user_id} href={`${base}&attendedBy=${encodeURIComponent(user_id)}`}
                  variant={selected?.user_id === user_id ? "secondary" : "ghost"} aria-current={selected?.user_id === user_id ? "page" : undefined}>
                  {name}
                </ButtonLink>
              ))}
            </nav>
          ) : null}
          <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {(selected ? [selected] : rows).map((row) => (
              <Panel key={row.user_id} className="min-w-0 p-4">
                <h4 className="text-sm font-semibold text-lm-ink wrap-anywhere">{row.name}</h4>
                <dl className="mt-3 grid grid-cols-2 gap-2">
                  <div className="min-w-0">
                    <dt className="text-xs text-lm-ink-2">Respuestas</dt>
                    <dd className="font-mono text-xl text-lm-ink">{number.format(row.messages)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-lm-ink-2">Chats atendidos</dt>
                    <dd className="font-mono text-xl text-lm-ink">{number.format(row.conversations)}</dd>
                  </div>
                </dl>
                <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-lm-line pt-3">
                  {categories.map((tag) => (
                    <li key={tag} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-lm-ink">
                      <TagChip view={describeTag(tag, noOverrides)} />
                      <span className="font-mono">{number.format(row[tag])}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
          </div>
        </>
      )}
    </Section>
  );
}
