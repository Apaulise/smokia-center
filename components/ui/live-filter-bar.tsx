"use client";

import { Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { CrmPicker, type PickerOption } from "@/components/leads/crm/picker";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/utils";

export type LiveFilterField = {
  name: string;
  label: string;
  value: string;
  resetValue?: string;
  kind?: "search" | "month" | "date";
  options?: PickerOption[];
  placeholder?: string;
  maxLength?: number;
};

type Values = Record<string, string>;
const searchDelay = 220;

function signature(fields: LiveFilterField[], values: Values) {
  return JSON.stringify(fields.map(({ name }) => [name, values[name]?.trim() ?? ""]));
}

export function LiveFilterBar({ action, fields, fixed, className }: {
  action: string;
  fields: LiveFilterField[];
  fixed?: Values;
  className?: string;
}) {
  const id = useId();
  const router = useRouter();
  const serverValues = Object.fromEntries(fields.map(({ name, value }) => [name, value]));
  const applied = signature(fields, serverValues);
  const [state, setState] = useState({ applied, values: serverValues, requested: [] as string[] });
  const [pending, start] = useTransition();
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (state.applied !== applied) {
    const submitted = state.requested.includes(applied);
    setState({ applied, values: submitted ? state.values : serverValues, requested: submitted ? state.requested.filter((key) => key !== applied) : [] });
  }

  useEffect(() => {
    const cancel = () => clearTimeout(debounce.current);
    window.addEventListener("popstate", cancel);
    return () => {
      cancel();
      window.removeEventListener("popstate", cancel);
    };
  }, []);

  function apply(next: Values, delay = 0) {
    clearTimeout(debounce.current);
    setState((previous) => ({ ...previous, values: next }));
    function navigate() {
      const query = new URLSearchParams(fixed);
      for (const { name } of fields) {
        const value = next[name]?.trim();
        if (value) query.set(name, value);
      }
      const url = query.size ? `${action}?${query}` : action;
      if (url === window.location.pathname + window.location.search) return;
      const key = signature(fields, next);
      setState((previous) => ({ ...previous, requested: [...previous.requested.slice(-9), key] }));
      start(() => router.replace(url, { scroll: false }));
    }
    if (delay) debounce.current = setTimeout(navigate, delay);
    else navigate();
  }

  const reset = Object.fromEntries(fields.map(({ name, resetValue }) => [name, resetValue ?? ""]));
  const hasFilters = fields.some(({ name }) => (state.values[name] ?? "") !== reset[name]);

  return (
    <form action={action} method="get" aria-busy={pending}
      className={cn("flex min-w-0 flex-wrap items-end gap-x-3 gap-y-2", className)}
      onSubmit={(event) => {
        event.preventDefault();
        apply(state.values);
      }}>
      {Object.entries(fixed ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {fields.map(({ name, label, kind, options, placeholder, maxLength }) => {
        const control = `${id}-${name}`;
        const value = state.values[name] ?? "";
        return (
          <Field key={name} htmlFor={control} label={label}
            className={cn("min-w-0", kind === "search" ? "flex-1 basis-full sm:basis-48" : "max-w-full flex-1 basis-28 sm:max-w-52 sm:flex-none")}>
            {kind ? (
              <div className="relative min-w-0">
                {kind === "search" ? <Search size={15} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-lm-ink-2" /> : null}
                <Input id={control} name={name} type={kind} value={value} placeholder={placeholder} maxLength={maxLength}
                  autoComplete="off" className={cn("min-h-11 text-base sm:text-sm", kind === "search" && "pl-9")}
                  onChange={(event) => apply({ ...state.values, [name]: event.currentTarget.value }, kind === "search" ? searchDelay : 0)} />
              </div>
            ) : (
              <CrmPicker id={control} name={name} label={label} options={options ?? []}
                value={value} onChange={(next) => apply({ ...state.values, [name]: next })} />
            )}
          </Field>
        );
      })}
      {hasFilters ? <Button type="button" variant="ghost" className="min-h-11" onClick={() => apply(reset)}><X size={14} aria-hidden /> Limpiar</Button> : null}
      {pending ? <span role="status" className="sr-only">Actualizando resultados</span> : null}
    </form>
  );
}
