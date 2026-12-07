import { ButtonExternalLink, ButtonLink } from "@/components/ui/button";
import { taskDate } from "@/lib/crm/model";
import { fathomLink } from "@/lib/fathom/model";
import type { getProjectSourceBrief } from "@/lib/fathom/project-brief-queries";

export function ProjectSourceBrief({ brief, source }: NonNullable<Awaited<ReturnType<typeof getProjectSourceBrief>>>) {
  const fields = [
    ["Problema", brief.problem],
    ["Alcance", brief.scope],
    ["Supuestos", brief.assumptions],
    ["Preguntas abiertas", brief.questions],
    ["Criterios de aceptación", brief.acceptance],
  ].filter(([, value]) => value);
  const fathomUrl = fathomLink(source.fathom_url);

  return (
    <section className="grid min-w-0 gap-3 rounded-lm-lg border border-lm-line p-4" aria-labelledby="project-brief">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="project-brief" className="font-semibold text-lm-ink">Brief confirmado</h2>
        <div className="flex flex-wrap gap-2">
          {source.client_id ? <ButtonLink href={`/leads/clientes/${source.client_id}#minuta-${source.id}`}>Ver minuta de origen</ButtonLink> : null}
          {fathomUrl ? <ButtonExternalLink href={fathomUrl} variant="ghost">Abrir en Fathom</ButtonExternalLink> : null}
        </div>
      </div>
      <p className="text-sm wrap-anywhere text-lm-ink-2">{source.title}</p>
      <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
        {fields.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-sm font-medium text-lm-ink">{label}</dt>
            <dd className="mt-1 whitespace-pre-wrap text-sm wrap-anywhere text-lm-ink-2">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-1 text-sm font-semibold text-lm-ink">Hitos del brief</h3>
      <ol className="grid min-w-0 gap-2 sm:grid-cols-2">
        {brief.milestones.map((milestone, index) => (
          <li key={index} className="min-w-0 rounded-lm-md border border-lm-line p-3 text-sm wrap-anywhere">
            <p className="font-medium text-lm-ink">{milestone.name}</p>
            {milestone.dueOn ? <time className="text-xs text-lm-ink-2" dateTime={milestone.dueOn}>{taskDate(milestone.dueOn)}</time> : null}
            {milestone.acceptance ? <p className="mt-1 whitespace-pre-wrap text-lm-ink-2">{milestone.acceptance}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
