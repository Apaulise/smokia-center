"use client";

import { Activity } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { appendSample, calibrateClock, type ClockSample, incomingTimes, metricNames, summarize, type Connection, type Metric, type Samples } from "@/lib/chats/latency";
import type { ThreadMessage } from "@/lib/chats/inbox";
import type { SendResult } from "@/lib/chats/actions";

const labels = { live: "En vivo", connecting: "Conectando", recovering: "Reconectando", offline: "Sin conexión" };

function duration(ms: number) {
  return ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toLocaleString("es-AR", { maximumFractionDigits: 2 }) + " s";
}

export function useInboxMetrics(selected: string | null, messages?: ThreadMessage[]) {
  const [samples, setSamples] = useState<Samples>({});
  const [open, setOpen] = useState(false);
  const sources = useRef(new Map<string, string>());
  const [pgState, diagnostics] = useState("");
  const [arrivals, setArrivals] = useState<string[]>([]);
  const [path, setPath] = useState("");
  function arrival(id: string, source: string) {
    const map = sources.current;
    if (map.has(id)) return;
    if (map.size >= 100) map.delete(map.keys().next().value!);
    map.set(id, source);
  }
  const visibleSince = useRef(Infinity);
  const clock = useRef<ClockSample | null>(null);
  const calibrate = useCallback((start: number, response: Response) => {
    clock.current = calibrateClock(clock.current, start, Date.now(),
      Number(response.headers.get("X-Inbox-Received")), Number(response.headers.get("X-Inbox-Sent")));
  }, []);
  const sends = useRef(new Map<string, { start: number; delivered?: boolean }>());
  const seen = useRef(new Set<string>());
  const record = useCallback((key: Metric, ms: number) => {
    setSamples(old => appendSample(old, key, ms));
  }, []);

  useEffect(() => {
    function reset() {
      visibleSince.current = document.visibilityState === "visible" ? Date.now() : Infinity;
      seen.current.clear();
    }
    reset();
    document.addEventListener("visibilitychange", reset);
    return () => document.removeEventListener("visibilitychange", reset);
  }, [selected]);

  const receipt = useCallback((id: string, status: unknown) => {
    const send = sends.current.get(id);
    if (!send) return;
    if (status === "delivered" && !send.delivered) {
      send.delivered = true;
      record("delivery", performance.now() - send.start);
    } else if (status === "read" || status === "played" || status === "failed") {
      record(status === "failed" ? "failure" : "read", performance.now() - send.start);
      sends.current.delete(id);
    }
  }, [record]);

  function signal(upstream: number, storage: number) {
    record("upstream", upstream);
    record("persist", storage);
  }

  function confirm(start: number, result: SendResult) {
    record(result.ok ? "send" : "failure", performance.now() - start);
    if (result.providerMs !== undefined) record("provider", result.providerMs);
    if (!result.sent) return;
    const pending = sends.current;
    if (pending.size >= 100) pending.delete(pending.keys().next().value!);
    pending.set(result.sent.id, { start });
    receipt(result.sent.id, result.sent.delivery_status);
  }

  useEffect(() => {
    if (!messages) return;
    const offset = clock.current?.offset ?? 0;
    const fresh = messages.filter(m => {
      if (m.direction === "OUT") receipt(m.id, m.delivery_status);
      return m.direction === "IN" && !seen.current.has(m.id) && Date.parse(m.occurred_at) >= visibleSince.current + offset;
    });
    if (!fresh.length) return;
    // Segundo frame después del commit. No medir una pestaña oculta o una burbuja fuera del área visible.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (document.visibilityState !== "visible") return;
        const now = Date.now() + offset;
        for (const m of fresh) {
          seen.current.add(m.id);
          const rect = document.getElementById("dm-" + m.id)?.getBoundingClientRect();
          if (!rect?.height || rect.bottom <= 0 || rect.top >= window.innerHeight) continue;
          const times = incomingTimes(Date.parse(m.occurred_at), Date.parse(m.created_at), now, visibleSince.current + offset);
          if (!times) continue;
          const via = sources.current.get(m.id) ?? "Sincronización general";
          setPath(via);
          const line = new Date(m.occurred_at).toLocaleTimeString("es-AR") + " · " + via + " · " + duration(times.incoming) + " (pantalla " + duration(times.render) + ")";
          setArrivals(old => [line, ...old].slice(0, 5));
          record("storage", times.storage);
          record("render", times.render);
          record("incoming", times.incoming);
        }
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [messages, receipt, record]);

  function trigger(state: Connection, compact = false) {
    return (
      <button type="button" onClick={() => setOpen(true)} aria-label={"Tiempos del inbox · " + labels[state]}
        title={"Tiempos del inbox · " + labels[state]}
        className={"inline-flex shrink-0 items-center justify-center gap-1 rounded-lm-sm text-xs hover:bg-lm-raised focus-visible:lm-focus " +
          (compact ? "size-11 lg:hidden " : "min-h-8 px-2 ") +
          (state === "live" ? "text-lm-success" : state === "offline" ? "text-lm-danger" : "text-lm-signal-text")}>
        <Activity className="size-4" aria-hidden />
        {!compact && labels[state]}
      </button>
    );
  }

  const dialog = (state: Connection, lastSync: number | null) => (
    <Dialog open={open} onClose={() => setOpen(false)} title="Tiempos del inbox" sheet>
      <div className="space-y-4 text-sm">
        <p role="status">{labels[state]} · {lastSync ? "Última sincronización con Zernio " + new Date(lastSync).toLocaleTimeString("es-AR") : "Sin sincronización confirmada"}</p>
        {selected && <p>Realtime del chat · {pgState || "Conectando"}</p>}
        {path && <p>Último DM medido · {path}</p>}
        <p className="text-xs text-lm-ink-2">El chat visible verifica mensajes nuevos directamente en la base. La bandeja se actualiza al volver a esta pestaña.</p>
        <table className="w-full text-right text-xs tabular-nums">
          <thead><tr><th className="text-left font-normal">Medición</th><th>Última</th><th>Mediana</th><th>P95</th></tr></thead>
          <tbody>{(Object.keys(metricNames) as Metric[]).map(key => {
            const values = samples[key] ?? [];
            const summary = summarize(values);
            return <tr key={key} className="border-t border-lm-line">
              <th scope="row" className="py-2 text-left font-normal">{metricNames[key]} <span className="text-lm-ink-3">({values.length})</span></th>
              {[summary?.last, summary?.median, summary?.p95].map((ms, i) => <td className="whitespace-nowrap pl-1" key={i}>{ms == null ? "—" : duration(ms)}</td>)}
            </tr>;
          })}</tbody>
        </table>
        {arrivals.length > 0 && <div className="text-xs">Últimas llegadas de la sesión{arrivals.map((line, i) => <p key={i}>{line}</p>)}</div>}
        <p className="text-xs text-lm-ink-2">Las dos etapas del webhook se miden al recibir el aviso. Pueden incluir mensajes fuera de pantalla.</p>
        <p className="text-xs text-lm-ink-2">Últimas 100 muestras por medida desde que abriste la bandeja. El 95 % tardó hasta el valor P95. La llegada a pantalla es aproximada y se mide con el chat visible.</p>
        <p className="text-xs text-lm-ink-2">El CRM confirma que Zernio aceptó el envío. La entrega y la lectura se miden solo si llega el aviso correspondiente.</p>
      </div>
    </Dialog>
  );
  return { diagnostics, signal, arrival, record, confirm, receipt, trigger, dialog, calibrate };
}
