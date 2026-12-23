"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ComponentProps } from "react";

// Conserva la precarga parcial de Next. Pedir la pantalla completa sólo si
// hay intención de navegar, nunca al recorrer el menú o con ahorro de datos.
export function IntentLink(props: ComponentProps<typeof Link>) {
  const [warm, setWarm] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function cancel() { clearTimeout(timer.current); }
  useEffect(() => cancel, []);
  function prepare(delay: number) {
    cancel();
    const network = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (warm || props["aria-current"] || !navigator.onLine || network?.saveData || network?.effectiveType?.includes("2g")) return;
    timer.current = setTimeout(() => setWarm(true), delay);
  }
  return <Link {...props} prefetch={warm ? true : undefined}
    onPointerEnter={e => { if (e.pointerType === "mouse") prepare(100); }}
    onPointerLeave={cancel} onFocus={() => prepare(80)} onBlur={cancel}
    onTouchStart={() => prepare(0)} />;
}
