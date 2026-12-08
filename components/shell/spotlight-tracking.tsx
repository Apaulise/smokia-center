"use client";

import { useEffect } from "react";

export function SpotlightTracking() {
  useEffect(() => {
    const enabled = window.matchMedia("(any-hover: hover) and (prefers-reduced-motion: no-preference)");
    let active: HTMLElement | null = null;
    let glow: HTMLElement | null = null;
    let frame = 0;
    let pointerX = 0;
    let pointerY = 0;

    function clear() {
      active?.removeAttribute("data-illuminated");
      active = glow = null;
      cancelAnimationFrame(frame);
      frame = 0;
    }

    function paint() {
      frame = 0;
      if (!active || !glow || !active.isConnected || !enabled.matches) return clear();
      const rect = active.getBoundingClientRect();
      const x = pointerX - rect.left;
      const y = pointerY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return clear();
      glow.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      active.setAttribute("data-illuminated", "");
    }

    function move(event: PointerEvent) {
      if (!enabled.matches || event.pointerType === "touch" || event.buttons) return clear();
      const card = event.target instanceof Element ? event.target.closest<HTMLElement>(".lm-spotlight") : null;
      if (card !== active) {
        clear();
        active = card;
        glow = card?.querySelector<HTMLElement>(":scope > .lm-spotlight-layer > span") ?? null;
      }
      if (!active || !glow) return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    }

    function leave(event: PointerEvent) {
      if (active && (!(event.relatedTarget instanceof Node) || !active.contains(event.relatedTarget))) clear();
    }

    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerout", leave, { passive: true });
    document.addEventListener("pointercancel", clear, { passive: true });
    document.addEventListener("scroll", clear, { capture: true, passive: true });
    window.addEventListener("blur", clear);
    enabled.addEventListener("change", clear);
    return () => {
      clear();
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerout", leave);
      document.removeEventListener("pointercancel", clear);
      document.removeEventListener("scroll", clear, true);
      window.removeEventListener("blur", clear);
      enabled.removeEventListener("change", clear);
    };
  }, []);

  return null;
}
