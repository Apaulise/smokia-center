"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { signUpWithEmail } from "@/app/(auth)/login/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { createClient } from "@/lib/supabase/client";

type Mode = "sign-in" | "sign-up";

/**
 * Login por email/contraseña, al lado de Google. El registro pasa por
 * `signUpWithEmail` (servidor) para chequear la allowlist antes de crear la
 * cuenta; el sign-in va directo desde el cliente.
 *
 * El proyecto de Supabase pide confirmar el mail al registrarse
 * (mailer_autoconfirm = false), así que "Crear cuenta" no deja sesión
 * iniciada al toque: hay que abrir el link que llega por mail. `mode` es
 * controlado por `LoginScreen` (Design System §08): la cita del panel de
 * marca cambia con sign-in/sign-up, así que ese estado vive un nivel arriba.
 */
export function EmailSignInForm({
  next,
  mode,
  onModeChange,
  existingAccountOnly = false,
}: {
  next: string;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  existingAccountOnly?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedUp, setSignedUp] = useState(false);

  async function onSubmit(formEvent: React.FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    setPending(true);
    setError(null);
    setSignedUp(false);

    const formData = new FormData(formEvent.currentTarget);
    const email = String(formData.get("email") ?? "");
    const password = String(formData.get("password") ?? "");

    if (mode === "sign-up") {
      const result = await signUpWithEmail(email, password);
      setPending(false);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setSignedUp(true);
      return;
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setPending(false);
      return;
    }
    router.push(next);
    router.refresh();
  }

  return (
    <div>
      {/* method="post" es defensa en profundidad: si el JS todavía no se enganchó (hidratación lenta,
          error), el navegador manda el submit nativo, y sin esto el default es GET — la contraseña
          quedaría en la URL, en el historial y en los logs del servidor. */}
      <form onSubmit={onSubmit} method="post" className="flex flex-col gap-4">
        <Field label="Email" htmlFor="email">
          <Input id="email" name="email" type="email" autoComplete="email" required className="h-10 sm:h-12" />
        </Field>
        <Field
          label={
            mode === "sign-in" ? (
              <span className="flex items-center justify-between">
                Contraseña
                {!existingAccountOnly ? <Link
                  href="/recuperar"
                  className="text-[12px] font-normal text-lm-ink-3 underline-offset-4 hover:text-lm-ink hover:underline"
                >
                  ¿Olvidaste tu contraseña?
                </Link> : null}
              </span>
            ) : (
              "Contraseña"
            )
          }
          htmlFor="password"
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            minLength={6}
            required
            className="h-10 sm:h-12"
          />
        </Field>

        <Button type="submit" variant="primary" disabled={pending} className="mt-1 h-10 w-full sm:h-12">
          {pending ? "Un momento…" : mode === "sign-in" ? "Ingresar" : "Crear cuenta"}
        </Button>
      </form>

      {error ? <p className="mt-3 text-[13px] text-lm-danger">{error}</p> : null}
      {signedUp ? (
        <p className="mt-3 text-[13px] text-lm-success">Cuenta creada. Confirmá el mail que te llegó para poder ingresar.</p>
      ) : null}

      {!existingAccountOnly ? <button
        type="button"
        onClick={() => {
          onModeChange(mode === "sign-in" ? "sign-up" : "sign-in");
          setError(null);
          setSignedUp(false);
        }}
        className="mt-4 text-[13px] text-lm-ink-2 underline-offset-4 hover:text-lm-ink hover:underline"
      >
        {mode === "sign-in" ? "¿No tenés cuenta? Crear cuenta" : "¿Ya tenés cuenta? Ingresar"}
      </button> : null}
    </div>
  );
}
