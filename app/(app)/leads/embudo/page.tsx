import { ArrowDownRight, ArrowLeft, ArrowRight, ChevronRight, Users } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import { NewAgencyLead } from "@/components/agency/new-lead";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Kpi, KpiRow } from "@/components/ui/kpi-row";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { Spotlight } from "@/components/ui/spotlight";
import { getPipeline, getPipelineLists, pipelineColumns, pipelinePageSize, type PipelineColumn } from "@/lib/agency/pipeline";
import { acquisitionLabel, acquisitionSources } from "@/lib/leads/acquisition";
import { STATUS_LABEL } from "@/lib/leads/status";

export const metadata = { title: "CRM comercial" };

const PATH = "/leads/embudo";
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export default async function PipelinePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const query = (first(params.q) ?? "").trim().slice(0, 80);
  const source = acquisitionSources.find(({ value }) => value === first(params.origen))?.value ?? "";
  const stage = pipelineColumns.find((column) => column === first(params.etapa));
  const parsedPage = Number(first(params.pagina));
  const page = stage && Number.isSafeInteger(parsedPage) && parsedPage > 0 ? Math.min(parsedPage, 100_000) : 1;
  const [columns, lists] = await Promise.all([getPipeline(query, source, stage, page), getPipelineLists()]);

  function href(column?: PipelineColumn, number = 1) {
    const next = new URLSearchParams();
    if (query) next.set("q", query);
    if (source) next.set("origen", source);
    if (column) next.set("etapa", column);
    if (number > 1) next.set("pagina", String(number));
    return next.size ? `${PATH}?${next}` : PATH;
  }

  const total = columns.reduce((sum, column) => sum + column.total, 0);
  const count = (name: PipelineColumn) => columns.find(({ column }) => column === name)?.total ?? 0;
  const active = total - count("Ganados") - count("Perdidos");

  return (
    <>
      <HeaderBar breadcrumb="Agencia / CRM" />
      <div className="mx-auto grid w-full max-w-[1500px] gap-6 px-4 py-7 sm:px-6 lg:px-8">
        <PageHeading title="CRM comercial" description="Revisá oportunidades por etapa y abrí la ficha para avanzar." action={<NewAgencyLead lists={lists} />} />
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/leads/clientes"><Users size={15} aria-hidden /> Clientes</ButtonLink>
          <ButtonLink href="/leads/lista" variant="ghost">Listas de prospección <ArrowDownRight size={15} aria-hidden /></ButtonLink>
        </div>
        {!stage ? (
          <KpiRow>
            <Kpi label="Leads del filtro" value={total} signal mark />
            <Kpi label="En curso" value={active} />
            <Kpi label="Ganados" value={count("Ganados")} />
            <Kpi label="Perdidos o descartados" value={count("Perdidos")} />
          </KpiRow>
        ) : null}
        <search aria-label="Buscar oportunidades">
          <Form key={JSON.stringify([query, source, stage])} action={PATH} className="flex flex-wrap items-end gap-3 rounded-lm-lg border border-lm-line bg-lm-surface/70 p-3 sm:p-4">
            <Field label="Buscar lead" htmlFor="agency-pipeline-search" className="min-w-0 flex-1 basis-48">
              <Input id="agency-pipeline-search" name="q" type="search" defaultValue={query} maxLength={80} className="min-h-11 text-base sm:text-sm" placeholder="Nombre, correo o teléfono" />
            </Field>
            <Field label="Origen" htmlFor="agency-pipeline-source" className="min-w-0">
              <Select id="agency-pipeline-source" name="origen" defaultValue={source} className="min-h-11">
                <option value="">Todos</option>
                {acquisitionSources.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </Field>
            <Field label="Etapa" htmlFor="agency-pipeline-stage" className="min-w-0">
              <Select id="agency-pipeline-stage" name="etapa" defaultValue={stage ?? ""} className="min-h-11">
                <option value="">Todas</option>
                {pipelineColumns.map((column) => <option key={column} value={column}>{column}</option>)}
              </Select>
            </Field>
            <Button type="submit" className="min-h-11">Buscar</Button>
            {query || source || stage ? <ButtonLink href={PATH} variant="ghost" className="min-h-11">Limpiar</ButtonLink> : null}
          </Form>
        </search>
        {stage ? (
          <div className="flex flex-wrap items-center gap-2">
            <ButtonLink href={href()} variant="ghost"><ArrowLeft size={16} aria-hidden /> Volver al tablero</ButtonLink>
            <span className="text-sm text-lm-ink-2">{total} {total === 1 ? "oportunidad" : "oportunidades"}</span>
          </div>
        ) : null}
        <div className={stage ? "grid gap-3" : "grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"}>
          {columns.map(({ column, rows, total: columnCount }) => (
            <section key={column} className="lm-spotlight min-w-0 rounded-lm-lg border border-lm-line bg-lm-surface/70">
              <Spotlight />
              <div className="flex items-center justify-between gap-2 border-b border-lm-line px-4 py-3">
                <h2 className="text-sm font-semibold text-lm-ink">{column}</h2>
                <span className="rounded-full bg-lm-ink/6 px-2 py-0.5 text-xs tabular-nums text-lm-ink-2">{columnCount}</span>
              </div>
              {rows.length ? (
                <ul className="divide-y divide-lm-line">
                  {rows.map((lead) => {
                    const origin = acquisitionLabel(lead.acquisition_source) ?? lead.lead_lists?.name;
                    return (
                      <li key={lead.id}>
                        <Link href={`/leads/${lead.id}`} prefetch={false} className="group lm-pressable flex min-h-14 items-center gap-2 px-4 py-2.5 hover:bg-lm-ink/5 focus-visible:lm-focus">
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium wrap-anywhere text-lm-ink">{lead.name}</span>
                            <span className="mt-1 block text-xs wrap-anywhere text-lm-ink-2">{STATUS_LABEL[lead.status]}{origin ? ` · ${origin}` : ""}</span>
                          </span>
                          <ChevronRight size={15} className="shrink-0 text-lm-ink-2 group-hover:text-lm-signal-text" aria-hidden />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="px-4 py-3 text-sm text-lm-ink-2">Sin leads en esta página.</p>}
              {!stage && columnCount > rows.length ? (
                <Link href={href(column)} className="inline-flex min-h-11 items-center gap-1 px-4 text-sm text-lm-signal-text hover:underline focus-visible:lm-focus">
                  Ver los {columnCount} <span className="sr-only">de {column}</span><ArrowRight size={14} aria-hidden />
                </Link>
              ) : null}
            </section>
          ))}
        </div>
        {stage && (page > 1 || total > pipelinePageSize) ? (
          <nav aria-label="Páginas de oportunidades" className="flex flex-wrap gap-2">
            {page > 1 ? <ButtonLink href={href(stage, page - 1)}>Anterior</ButtonLink> : null}
            {page * pipelinePageSize < total ? <ButtonLink href={href(stage, page + 1)}>Siguiente</ButtonLink> : null}
          </nav>
        ) : null}
      </div>
    </>
  );
}
