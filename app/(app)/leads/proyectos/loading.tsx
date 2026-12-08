import { HeaderBar, PageHeading } from "@/components/ui/page-header";

export default function ProjectsLoading() {
  return (
    <>
      <HeaderBar breadcrumb="Gestor de Leads / Proyectos" />
      <div className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-7 sm:px-6 lg:px-8">
        <PageHeading title="Proyectos" />
        <div role="status" className="grid gap-5 motion-safe:animate-pulse">
          <span className="sr-only">Cargando proyectos…</span>
          <div className="h-20 rounded-lm-lg border border-lm-line bg-lm-surface/50" />
          <div className="h-11 w-4/5 rounded-lm-md bg-lm-surface/50" />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3" aria-hidden>
            {[0, 1, 2].map((item) => <div key={item} className="h-40 rounded-lm-lg border border-lm-line bg-lm-surface/50" />)}
          </div>
        </div>
      </div>
    </>
  );
}
