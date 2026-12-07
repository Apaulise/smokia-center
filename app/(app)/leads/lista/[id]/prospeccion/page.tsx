import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { OutreachCard } from "@/components/leads/outreach/outreach-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyLine } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/field";
import { HeaderBar, PageHeading } from "@/components/ui/page-header";
import { listOutreach } from "@/lib/leads/outreach/queue";
import { getLeadList } from "@/lib/leads/queries";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Prospección · Listas" };

const stateOptions = [
  ["all", "Todos"], ["pending", "Para revisar"], ["approved", "Aprobados"],
  ["new", "Sin borrador"], ["sent", "Envío registrado"],
] as const;

export default async function ListOutreachPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; estado?: string; page?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const list = await getLeadList(id);
  if (!list) notFound();

  const name = typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
  const state = stateOptions.find(([value]) => value === query.estado)?.[0] ?? "all";
  const rawPage = Number(query.page);
  const page = Number.isSafeInteger(rawPage) && rawPage >= 1 && rawPage <= 100_000 ? rawPage : 1;
  const base = `/leads/lista/${id}`;
  const path = `${base}/prospeccion`;
  const { ready, hasNext, rows } = await listOutreach(await createClient(), id, name, state, page);
  const pageLink = (number: number) => `${path}?${new URLSearchParams({ q: name, estado: state, page: String(number) })}`;

  return (
    <>
      <HeaderBar breadcrumb={`Gestor de Leads / Listas / ${list.name} / Prospección`} />
      <div className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-7 sm:px-6 lg:px-8">
        <PageHeading title="Prospección" description={`${list.name} · Revisá y aprobá las aperturas. Copiá el mensaje aprobado para enviarlo manualmente en WhatsApp.`}
          action={<ButtonLink href={base} variant="ghost" className="min-h-11"><ArrowLeft size={16} />Volver a la lista</ButtonLink>} />
        {!ready ? <EmptyLine>Prospección requiere la migración de este entorno.</EmptyLine> : (
          <>
            <search aria-label="Filtros de la cola de prospección">
              <form action={path} className="flex flex-wrap items-end gap-3">
                <Field label="Lead" htmlFor="outreach-search" className="min-w-40">
                  <Input id="outreach-search" name="q" type="search" defaultValue={name} maxLength={120} className="min-h-11" />
                </Field>
                <Field label="Estado" htmlFor="outreach-state">
                  <Select id="outreach-state" name="estado" defaultValue={state} className="min-h-11">
                    {stateOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </Field>
                <Button type="submit" className="min-h-11">Filtrar</Button>
                {(name || state !== "all") && <ButtonLink href={path} variant="ghost" className="min-h-11">Limpiar</ButtonLink>}
              </form>
            </search>
            {rows.length ? <ul className="grid gap-3">
              {rows.map((row) => <OutreachCard key={`${row.lead_id}/${row.revision ?? 0}`} row={row} listId={id} />)}
            </ul> : <EmptyLine>{name || state !== "all" || page > 1
              ? "No hay leads que coincidan con estos filtros."
              : "No hay borradores ni leads nuevos con teléfono disponibles en esta lista."}</EmptyLine>}
            {(page > 1 || hasNext) && <nav aria-label="Páginas de prospección" className="flex items-center justify-end gap-3">
              {page > 1 && <ButtonLink href={pageLink(page - 1)} className="min-h-11">Anterior</ButtonLink>}
              <span className="text-sm text-lm-ink-2">Página {page}</span>
              {hasNext && <ButtonLink href={pageLink(page + 1)} className="min-h-11">Siguiente</ButtonLink>}
            </nav>}
          </>
        )}
      </div>
    </>
  );
}
