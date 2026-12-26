"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ComponentProps } from "react";

function canWarm() {
  const network = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return navigator.onLine && document.visibilityState === "visible" && !network?.saveData && !network?.effectiveType?.includes("2g");
}

// La precarga completa se reserva para intención explícita o los dos saltos frecuentes en escritorio.
export function IntentLink({ warmAfter, ...props }: ComponentProps<typeof Link> & { warmAfter?: number }) {
  const [warm, setWarm] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function cancel() { clearTimeout(timer.current); }
  useEffect(() => cancel, []);
  useEffect(() => {
    if (!warmAfter || warm || !window.matchMedia("(hover: hover) and (min-width: 1024px)").matches) return;
    const id = setTimeout(() => { if (canWarm()) setWarm(true); }, warmAfter);
    return () => clearTimeout(id);
  }, [warmAfter, warm]);
  function prepare(delay: number) {
    cancel();
    if (warm || props["aria-current"] || !canWarm()) return;
    timer.current = setTimeout(() => setWarm(true), delay);
  }
  return <Link {...props} prefetch={warm ? true : undefined}
    onPointerEnter={e => { if (e.pointerType === "mouse") prepare(50); }}
    onPointerLeave={cancel} onFocus={() => prepare(40)} onBlur={cancel}
    onTouchStart={() => prepare(0)} />;
}
