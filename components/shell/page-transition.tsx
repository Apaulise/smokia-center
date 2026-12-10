"use client";

import { ViewTransition, type ReactNode } from "react";

/**
 * La pantalla nueva entra con un fundido corto. La barra lateral y el submenú
 * superior viven en el layout, fuera de la transición.
 *
 * Va en `template.tsx` y no en el layout: un layout persiste entre rutas y
 * nunca dispara "entrar"; un template se remonta en cada cambio de ruta. Eso
 * evita además remontar lo que vive en los layouts (BrandAutoSync, OpsLiveRefresh).
 * Sin soporte del navegador, o con movimiento reducido, la pantalla cambia sin animación.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="lm-page-in" default="none">
      {children}
    </ViewTransition>
  );
}
