"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { replayCases, replayOutcomes } from "@/lib/chats/attention-replay";
import { runAttentionReplay } from "@/lib/chats/attention-replay-actions";

const control = "min-h-11 w-full rounded-lm-sm border border-lm-line bg-lm-surface px-3 py-2 text-sm text-lm-ink focus-visible:lm-focus";

export function ReplayForm() {
  const [id, setId] = useState(replayCases[0].id);
  return <ReplayRunner key={id} id={id} changeCase={setId} />;
}

function ReplayRunner({ id, changeCase }: { id: string; changeCase: (id: string) => void }) {
  const current = replayCases.find((item) => item.id === id);
  const [result, action, pending] = useActionState(runAttentionReplay, {});

  return <form action={action} className="grid gap-4 rounded-lm-lg border border-lm-line bg-lm-surface p-4" aria-busy={pending}>
    <label className="grid gap-1 text-sm text-lm-ink-2">Caso
      <select name="case" className={control} value={id} onChange={(event) => changeCase(event.target.value)} disabled={pending}>
        {replayCases.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        <option value="propio">Conversación anonimizada</option>
      </select>
    </label>
    {current ? <>
      <pre className="whitespace-pre-wrap break-words rounded-lm-sm bg-lm-raised p-3 font-lm-sans text-sm">{current.transcript}</pre>
      <p className="text-sm text-lm-ink-2">Resultado esperado · {replayOutcomes[current.expected]}</p>
    </> : <>
      <label className="grid gap-1 text-sm text-lm-ink-2">Conversación
        <textarea name="transcript" required maxLength={9000} rows={7} className={control} placeholder={"Zernio: Te mandamos el recurso.\nContacto: Quiero explorar esto para mi equipo."} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input name="automated" type="checkbox" value="yes" /> Pasó por una automatización de Zernio
      </label>
      <label className="grid gap-1 text-sm text-lm-ink-2">Resultado esperado
        <select name="expected" className={control}>{Object.entries(replayOutcomes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      </label>
    </>}
    <Button type="submit" variant="primary" className="min-h-11 justify-self-start" disabled={pending}>{pending ? "Evaluando…" : "Ejecutar prueba"}</Button>
    {result.error ? <p role="alert" className="text-sm text-lm-danger">{result.error}</p> : null}
    {result.actual ? <div role="status" className="grid gap-2 rounded-lm-sm border border-lm-line p-3 text-sm">
      <p className="font-semibold">{result.actual === result.expected ? "Coincide con lo esperado" : "Revisar la decisión"}</p>
      <p>Resultado observado · {replayOutcomes[result.actual]}</p>
      {result.reason ? <p className="text-lm-ink-2">{result.reason}</p> : null}
      {result.draft ? <blockquote className="whitespace-pre-wrap break-words rounded-lm-sm bg-lm-raised p-2">{result.draft}</blockquote> : null}
    </div> : null}
  </form>;
}
