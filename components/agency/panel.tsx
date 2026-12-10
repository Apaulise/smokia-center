import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Spotlight } from "@/components/ui/spotlight";
import { cn } from "@/lib/utils";

export function AgencyPanel({ title, href, linkLabel, children, className, spotlight = true }: {
  title: ReactNode;
  href?: string;
  linkLabel?: string;
  children: ReactNode;
  className?: string;
  spotlight?: boolean;
}) {
  return (
    <section className={cn("min-w-0 rounded-lm-xl border border-lm-line bg-lm-surface/70 p-4 focus-within:border-lm-signal/40 sm:p-5", spotlight && "lm-spotlight", className)}>
      {spotlight ? <Spotlight /> : null}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold tracking-tight text-lm-ink">{title}</h2>
        {href ? (
          <Link href={href} className="inline-flex min-h-10 items-center gap-1.5 rounded-lm-sm text-xs font-medium text-lm-signal-text hover:underline focus-visible:lm-focus">
            {linkLabel ?? "Ver más"} <ArrowUpRight size={14} aria-hidden />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function AgencyPanelLoading({ label }: { label: string }) {
  return (
    <div role="status" className="grid gap-3 rounded-lm-xl border border-lm-line bg-lm-surface/70 p-4">
      <span className="sr-only">Cargando {label}</span>
      <div aria-hidden className="lm-smoke w-28" />
      <div aria-hidden className="h-24 rounded-lm-lg bg-lm-ink/4" />
    </div>
  );
}
