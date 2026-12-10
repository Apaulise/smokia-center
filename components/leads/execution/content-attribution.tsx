import Link from "next/link";

import { Panel, Section } from "@/components/ui/section";
import { Table, Td, TdSub, Th, Tr } from "@/components/ui/table";
import { getContentAttribution, type ContentAttributionRow } from "@/lib/chats/content-attribution-queries";
import { BUSINESS_TIME_ZONE, isoDateOf } from "@/lib/leads/calendar";

const stages = [
  ["dms", "Chats"],
  ["replied", "Respondieron"],
  ["leads", "Leads vinculados"],
  ["qualified", "Calificados"],
  ["booked", "Agendaron"],
  ["attended", "Asistieron"],
  ["won", "Ventas"],
] as const;
const originLabel = {
  comment: "Comentario y DM confirmados",
  automation_dm: "DM de la automatización",
  workflow: "Workflow de la pieza",
  unknown: "Origen de la pieza sin verificar",
};
const number = new Intl.NumberFormat("es-AR");
const date = new Intl.DateTimeFormat("es-AR", { timeZone: BUSINESS_TIME_ZONE, dateStyle: "short" });
const linkClass = "font-medium text-lm-ink underline decoration-lm-line underline-offset-4 hover:text-lm-signal-text focus-visible:lm-focus";

function instagramPermalink(raw: string | null) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && ["instagram.com", "www.instagram.com"].includes(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

function PieceLabel({ row }: { row: ContentAttributionRow }) {
  if (!row.platform_post_id) return <>Sin pieza verificada</>;
  const title = row.caption?.trim().split("\n")[0] || `Publicación ${row.platform_post_id}`;
  const permalink = instagramPermalink(row.permalink);
  if (row.post_id) return <Link className={linkClass} href={`/marca/contenido/${row.post_id}`} prefetch={false}>{title}</Link>;
  if (permalink) return <a className={linkClass} href={permalink} target="_blank" rel="noreferrer">{title}</a>;
  return <>{title}</>;
}

function AttributionEvidence({ row }: { row: ContentAttributionRow }) {
  return (
    <details className="mt-2 text-xs text-lm-ink-2">
      <summary className="w-fit cursor-pointer py-1 font-medium focus-visible:lm-focus">Ver evidencia reciente</summary>
      <ul className="mt-1 flex flex-col gap-2">
        {row.evidence.map((item) => (
          <li key={item.conversation_id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-lm-line pt-2">
            <span>{date.format(new Date(item.acquired_at))} · {originLabel[item.kind]}</span>
            <Link className={linkClass} href={`/leads/chats?c=${item.conversation_id}${item.archived ? "&f=archivadas" : ""}`} prefetch={false}>Chat</Link>
            {item.lead_id ? <Link className={linkClass} href={`/leads/${item.lead_id}`} prefetch={false}>Lead</Link> : null}
            {item.appointment_at ? <Link className={linkClass} href={`/leads/agenda?view=semana&date=${isoDateOf(item.appointment_at)}`} prefetch={false}>Agenda</Link> : null}
            {item.client_id ? <Link className={linkClass} href={`/leads/clientes/${item.client_id}`} prefetch={false}>Cliente</Link> : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

export async function ContentAttribution({ days, post, compact = false, data }: {
  days: number;
  post?: string;
  compact?: boolean;
  data?: Awaited<ReturnType<typeof getContentAttribution>>;
}) {
  const { report, missing } = data ?? await getContentAttribution(days, post);
  const fullReport = `/leads/objetivo?period=${days}d${post ? `&post=${encodeURIComponent(post)}` : ""}#atribucion-instagram`;
  return (
    <div id={compact ? undefined : "atribucion-instagram"} className="min-w-0 scroll-mt-4">
      <Panel className="min-w-0 p-4 sm:p-5">
        <Section
          title={post ? "Atribución de esta pieza" : "Contenido → ventas"}
          description={compact
            ? `Instagram · últimos ${days} días`
            : "Seguimiento por chat desde el primer toque verificado. Las etapas se cuentan hasta hoy."}
          action={compact
            ? <Link className={linkClass} href={fullReport}>Ver atribución</Link>
            : post
              ? <Link className={linkClass} href={`/leads/objetivo?period=${days}d#atribucion-instagram`}>Ver todas las piezas</Link>
              : undefined}
        >
          {!report ? (
            <p className="text-sm text-lm-ink-2">{missing ? "Falta aplicar la migración de atribución." : "No se pudo cargar la atribución."}</p>
          ) : report.totals.dms === 0 ? (
            <p className="text-sm text-lm-ink-2">{post ? "Todavía no hay chats atribuidos a esta pieza en el período." : data ? "No hay chats de Instagram para la selección actual." : "Todavía no hay chats de Instagram registrados en el período."}</p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 xl:grid-cols-7">
                {stages.map(([key, label]) => (
                  <div key={key} className="min-w-0 border-t border-lm-line pt-2">
                    <dt className="text-xs text-lm-ink-2">{label}</dt>
                    <dd className="font-mono text-xl tabular-nums">{number.format(report.totals[key])}</dd>
                  </div>
                ))}
              </dl>
              {!post && report.totals.unknown > 0 ? (
                <p className="text-xs text-lm-ink-2">{number.format(report.totals.unknown)} {report.totals.unknown === 1 ? "chat sin pieza verificada" : "chats sin pieza verificada"}.</p>
              ) : null}
              {!compact ? (
                <>
                  <Table label="Atribución de contenido por publicación" className="min-w-[53rem]">
                    <thead>
                      <tr>
                        <Th scope="col" className="w-64">Pieza</Th>
                        {stages.map(([key, label]) => <Th scope="col" align="right" key={key} className="whitespace-nowrap">{label}</Th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {report.rows.map((row) => (
                        <Tr key={`${row.account_id}:${row.platform_post_id ?? "unknown"}`}>
                          <th scope="row" className="max-w-72 border-b border-lm-line px-3 py-2.5 text-left align-top font-normal wrap-anywhere">
                            <PieceLabel row={row} />
                            {row.account_handle ? <TdSub>@{row.account_handle.replace(/^@/, "")}</TdSub> : null}
                            <AttributionEvidence row={row} />
                          </th>
                          {stages.map(([key]) => <Td numeric key={key} className="align-top">{number.format(row[key])}</Td>)}
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                  {report.rows.length < report.total_rows ? <p className="text-xs text-lm-ink-2">Se muestran {report.rows.length} de {report.total_rows} filas. Los totales incluyen todas.</p> : null}
                  <p className="text-xs text-lm-ink-2">Una respuesta es un DM entrante. La calificación, las reuniones y los cierres salen del lead y la agenda; cada lead se acredita una vez.</p>
                </>
              ) : null}
            </>
          )}
        </Section>
      </Panel>
    </div>
  );
}
