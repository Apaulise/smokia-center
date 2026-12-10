"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { Toast } from "@/components/ui/feedback";
import { CrmPicker } from "@/components/leads/crm/picker";
import { updateLeadStatus } from "@/lib/leads/actions";
import { LEAD_STATUSES, STATUS_LABEL, STATUS_TEMPERATURE_GROUP, type LeadStatus } from "@/lib/leads/status";

const stageColors = {
  frio: "var(--color-lm-smoke-4)",
  curso: "var(--color-lm-info)",
  caliente: "var(--color-lm-signal)",
  ganado: "var(--color-lm-success)",
  pausa: "var(--color-lm-smoke-3)",
  salida: "var(--color-lm-danger)",
};

/**
 * Selector de estado del header de la ficha (Design System StatusBadge:
 * "en el header del detalle de lead, el badge funciona como selector para
 * cambiar de etapa"). Conserva el indicador de color del estado.
 */
export function StageSelect({ leadId, status }: { leadId: string; status: LeadStatus }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const errorTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleChange(next: LeadStatus) {
    startTransition(async () => {
      const result = await updateLeadStatus(leadId, next);
      if (result && !result.ok) {
        setError(result.message);
        if (errorTimeout.current) clearTimeout(errorTimeout.current);
        errorTimeout.current = setTimeout(() => setError(null), 5000);
      }
      router.refresh();
    });
  }

  return (
    <div className="relative inline-block">
      <CrmPicker label="Cambiar etapa" value={status} disabled={pending} className="min-h-10 text-[13px] sm:h-8 sm:min-h-8"
        options={LEAD_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value], swatch: stageColors[STATUS_TEMPERATURE_GROUP[value]] }))}
        onChange={(value) => handleChange(value as LeadStatus)} />
      {error ? (
        <div className="absolute top-full left-0 z-20 mt-2 w-72">
          <Toast tone="error">{error}</Toast>
        </div>
      ) : null}
    </div>
  );
}
