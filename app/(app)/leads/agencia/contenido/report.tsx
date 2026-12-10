import Link from "next/link";

import { AgencyPanel } from "@/components/agency/panel";
import { BrandLineChart } from "@/components/brand/dashboard/line-chart";
import { ContentAttribution } from "@/components/leads/execution/content-attribution";
import { ButtonLink } from "@/components/ui/button";
import { Meter } from "@/components/ui/card";
import { Kpi, KpiRow } from "@/components/ui/kpi-row";
import { Table, Td, TdSub, Th, Tr } from "@/components/ui/table";
import { getAgencyContentReport } from "@/lib/agency/content";
import {
  contentMetricLabels,
  contentMetrics,
  editorialStageLabels,
  faceLabels,
  faceOf,
  videoKinds,
  type ContentFilters,
  type contentWindow,
  type summarizeContent,
} from "@/lib/brand/content-analytics";
import { KIND_LABEL } from "@/lib/brand/planner/schema";
import { commercialStages, getAgencyContentAttribution } from "@/lib/chats/content-attribution-queries";
import { BUSINESS_TIME_ZONE } from "@/lib/leads/calendar";

const number = new Intl.NumberFormat("es-AR");
const date = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: BUSINESS_TIME_ZONE });
const reachSeries = [{ key: "reach", label: "Alcance diario", color: "var(--color-lm-signal-text)", area: true }];
const interactionSeries = [{ key: "total_interactions", label: "Interacciones", color: "var(--color-lm-success)", area: true }];
const rowHeading = "border-b border-lm-line px-3 py-2.5 text-left font-medium wrap-anywhere";
const size = 10;
type Window = ReturnType<typeof contentWindow>;
type Summary = ReturnType<typeof summarizeContent>;

function Value({ value }: { value: number | null }) {
  return value === null
    ? <><span aria-hidden>—</span><span className="sr-only">Sin dato</span></>
    : <>{number.format(value)}</>;
}

function GroupRow({ label, summary }: { label: string; summary: Summary }) {
  return (
    <Tr>
      <th scope="row" className={rowHeading}>{label}</th>
      <Td numeric>{number.format(summary.count)}</Td>
      {contentMetrics.map((key) => {
        const { total, observed } = summary.metrics[key];
        return (
          <Td key={key} numeric>
            <Value value={observed ? total : null} />
            {observed > 0 && observed < summary.count ? (
              <TdSub>{number.format(observed)} de {number.format(summary.count)} piezas</TdSub>
            ) : null}
          </Td>
        );
      })}
    </Tr>
  );
}

export async function ContentPerformance({ window, filters, page, baseHref }: {
  window: Window;
  filters: ContentFilters;
  page: number;
  baseHref: string;
}) {
  const metrics = await getAgencyContentReport(window, filters);
  const { content } = metrics;
  if (!metrics.account) return (
    <AgencyPanel title="Métricas de Instagram" href="/configuracion" linkLabel="Configuración">
      <p className="text-sm text-lm-ink-2">Conectá Instagram en Marca personal para sincronizar las métricas de tus publicaciones.</p>
    </AgencyPanel>
  );
  const followers = metrics.followersChange;
  const lastPage = Math.max(1, Math.ceil((content?.ranked.length ?? 0) / size));
  const currentPage = Math.min(page, lastPage);
  const start = (currentPage - 1) * size;
  const pageHref = (target: number) => `${baseHref}&pagina=${target}#clasificacion-publicaciones`;

  return (
    <div className="grid min-w-0 gap-4">
      {!content ? (
        <AgencyPanel title="Métricas por publicación">
          <p role="status" className="text-sm text-lm-ink-2">{metrics.missing ? "El reporte estará disponible al aplicar la migración de métricas de contenido." : "No se pudieron cargar las métricas por publicación."}</p>
        </AgencyPanel>
      ) : (
        <>
          <KpiRow>
            <Kpi label="Publicaciones" value={number.format(content.count)} />
            {contentMetrics.map((key) => {
              const { total, observed } = content.metrics[key];
              return (
                <Kpi key={key} label={contentMetricLabels[key]} signal={key === "views"} mark={key === "views"}
                  value={<Value value={observed ? total : null} />}
                  delta={content.count > 0 ? `${number.format(observed)} de ${number.format(content.count)} piezas con dato` : undefined}
                />
              );
            })}
          </KpiRow>
          <AgencyPanel title="Rendimiento por formato" spotlight={false}>
            <p className="mb-3 text-sm text-lm-ink-2">Métricas acumuladas al último corte disponible de cada pieza publicada durante el período. La presencia de cara se clasifica a mano.</p>
            {content.groups.length ? (
              <Table label="Métricas de publicaciones por formato" className="min-w-[29rem]">
                <thead>
                  <tr>
                    <Th scope="col">Formato</Th>
                    <Th scope="col" align="right">Piezas</Th>
                    {contentMetrics.map((key) => <Th scope="col" align="right" key={key}>{contentMetricLabels[key]}</Th>)}
                  </tr>
                </thead>
                <tbody>
                  {content.groups.map((group) => <GroupRow key={group.kind} label={KIND_LABEL[group.kind]} summary={group} />)}
                </tbody>
              </Table>
            ) : <p className="text-sm text-lm-ink-2">No hay publicaciones para la selección actual.</p>}
            {content.groups.some((group) => group.faces.length > 0) ? (
              <div className="mt-5">
                <h3 className="mb-2 text-sm font-semibold text-lm-ink">Presencia de cara en videos</h3>
                <Table label="Métricas de videos con y sin cara" className="min-w-[29rem]">
                  <thead>
                    <tr>
                      <Th scope="col">Formato y cara</Th>
                      <Th scope="col" align="right">Piezas</Th>
                      {contentMetrics.map((key) => <Th scope="col" align="right" key={key}>{contentMetricLabels[key]}</Th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {content.groups.flatMap(({ kind, faces }) => faces.map((group) => (
                      <GroupRow key={`${kind}-${group.face}`} label={`${KIND_LABEL[kind]} · ${faceLabels[group.face]}`} summary={group} />
                    )))}
                  </tbody>
                </Table>
              </div>
            ) : null}
          </AgencyPanel>
          <div id="clasificacion-publicaciones" className="min-w-0 scroll-mt-4">
            <AgencyPanel title="Ranking de publicaciones" href="/marca/contenido" linkLabel="Biblioteca" spotlight={false}>
              <p className="mb-3 text-sm text-lm-ink-2">Ordenado por {contentMetricLabels[filters.rank].toLowerCase()}. Abrí una pieza para editar su etapa o indicar si mostrás tu cara.</p>
              {content.ranked.length ? (
                <>
                  <Table label="Ranking y clasificación de publicaciones de Instagram" className="min-w-[38rem]">
                    <thead>
                      <tr>
                        <Th scope="col">Publicación</Th>
                        {contentMetrics.map((key) => (
                          <Th key={key} scope="col" align="right" aria-sort={filters.rank === key ? "descending" : undefined}>{contentMetricLabels[key]}</Th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {content.ranked.slice(start, start + size).map((post) => (
                        <Tr key={post.post_id}>
                          <th scope="row" className={`${rowHeading} max-w-72`}>
                            <Link href={`/marca/contenido/${post.post_id}`} prefetch={false}
                              className="line-clamp-2 rounded-lm-sm text-lm-ink hover:text-lm-signal-text hover:underline focus-visible:lm-focus">
                              {post.caption?.trim() || KIND_LABEL[post.kind]}
                            </Link>
                            <TdSub>{KIND_LABEL[post.kind]} · {date.format(new Date(post.published_at))} · {post.editorial_stage ?? "Sin etapa"}{post.stage_source === "automation" ? " por CTA" : ""}{videoKinds.has(post.kind) ? ` · ${faceLabels[faceOf(post.face_visible)]}` : ""}</TdSub>
                          </th>
                          {contentMetrics.map((key) => <Td key={key} numeric><Value value={post[key]} /></Td>)}
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                  {lastPage > 1 ? (
                    <nav aria-label="Páginas de publicaciones" className="mt-3 flex flex-wrap items-center gap-2">
                      {currentPage > 1 ? <ButtonLink href={pageHref(currentPage - 1)} className="min-h-10">Anterior</ButtonLink> : null}
                      <span className="px-1 text-xs text-lm-ink-2">Página {currentPage} de {lastPage}</span>
                      {currentPage < lastPage ? <ButtonLink href={pageHref(currentPage + 1)} className="min-h-10">Siguiente</ButtonLink> : null}
                    </nav>
                  ) : null}
                </>
              ) : <p className="text-sm text-lm-ink-2">No hay publicaciones para la selección actual.</p>}
            </AgencyPanel>
          </div>
        </>
      )}
      <section aria-labelledby="instagram-account-metrics" className="grid min-w-0 gap-3">
        <div>
          <h3 id="instagram-account-metrics" className="text-base font-semibold text-lm-ink">Cuenta de Instagram</h3>
          <p className="mt-1 text-sm text-lm-ink-2">Actividad de la cuenta durante el período, con los días disponibles.</p>
        </div>
        <KpiRow>
          <Kpi label="Alcance diario acumulado" value={<Value value={metrics.dailyReachSum} />} delta="Puede incluir a una misma cuenta varios días" />
          <Kpi label="Interacciones diarias acumuladas" value={<Value value={metrics.dailyInteractionsSum} />} />
          <Kpi label="Variación de seguidores" value={followers != null && followers > 0 ? `+${number.format(followers)}` : <Value value={followers} />} />
        </KpiRow>
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          <AgencyPanel title="Alcance por día" spotlight={false}><BrandLineChart points={metrics.timeline} series={reachSeries} /></AgencyPanel>
          <AgencyPanel title="Interacciones por día" spotlight={false}><BrandLineChart points={metrics.timeline} series={interactionSeries} /></AgencyPanel>
        </div>
      </section>
    </div>
  );
}

const commercialLabels = {
  ...editorialStageLabels,
  unknown: "Pieza sin etapa",
  unattributed: "Sin pieza verificada",
};

export async function ContentCommercial({ window, filters }: { window: Window; filters: ContentFilters }) {
  const data = await getAgencyContentAttribution(window.from, window.to, filters);
  const { report } = data;
  if (!report) return (
    <AgencyPanel title="Oportunidades por etapa">
      <p className="text-sm text-lm-ink-2">{data.missing ? "El reporte estará disponible al aplicar la migración de métricas de contenido." : "No se pudo cargar la atribución comercial."}</p>
    </AgencyPanel>
  );
  const grouped = commercialStages.filter((stage) => (
    (!filters.stage || stage === filters.stage)
    && (stage !== "unattributed" || (!filters.kind && !filters.face))
  )).map((stage) => ({ stage, ...report.by_stage[stage] }));
  const total = grouped.reduce((sum, group) => sum + group.opportunities, 0);
  return (
    <div className="grid min-w-0 gap-4">
      <AgencyPanel title="Oportunidades por etapa" spotlight={false}>
        <p className="mb-3 text-sm text-lm-ink-2">Chats adquiridos en el período por su primer toque. Una oportunidad es un lead único que llegó a calificación, reunión o venta. Las etapas describen la pieza que originó el chat.</p>
        {report.totals.dms ? (
          <Table label="Oportunidades por etapa de contenido" className="min-w-[36rem]">
            <thead>
              <tr>
                <Th scope="col">Etapa</Th>
                <Th scope="col" align="right">Chats</Th>
                <Th scope="col" align="right">Leads</Th>
                <Th scope="col" align="right">Oportunidades</Th>
                <Th scope="col" align="right">Agendados</Th>
                <Th scope="col" align="right">Ventas</Th>
              </tr>
            </thead>
            <tbody>
              {grouped.map((group) => (
                <Tr key={group.stage}>
                  <th scope="row" className={rowHeading}>{commercialLabels[group.stage]}</th>
                  <Td numeric>{number.format(group.dms)}</Td>
                  <Td numeric>{number.format(group.leads)}</Td>
                  <Td numeric className="font-semibold text-lm-signal-text">
                    <span>{number.format(group.opportunities)}</span>
                    {total > 0 ? (
                      <div aria-hidden className="mt-1 ml-auto max-w-20"><Meter percent={100 * group.opportunities / total} tone="signal" /></div>
                    ) : null}
                  </Td>
                  <Td numeric>{number.format(group.booked)}</Td>
                  <Td numeric>{number.format(group.won)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        ) : <p className="text-sm text-lm-ink-2">No hay chats de Instagram para la selección actual.</p>}
      </AgencyPanel>
      {report.totals.dms ? <ContentAttribution days={window.days} data={data} /> : null}
    </div>
  );
}