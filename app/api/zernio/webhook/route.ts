// ⚠️ SERVICE ROLE — saltea RLS. Ver CLAUDE.md §4: cualquier cambio acá se revisa a mano.
//
// Webhook de Zernio (inbox omnicanal, Plans/01-inbox-omnicanal-zernio.md §1.25).
// A diferencia del de Apify, éste SÍ viene firmado: `X-Zernio-Signature` es el
// HMAC-SHA256 del body crudo con el secreto que generamos al crear el endpoint
// (lib/chats/actions.ts) y que guardamos cifrado por cuenta.
//
// El aislamiento entre usuarios depende de este archivo y de lib/chats/ingest.ts:
//   1. El owner sale de `channel_accounts` por `zernio_account_id`, NUNCA del
//      body. El id del body sólo elige qué secreto probar; lo que autoriza es
//      que la firma coincida.
//   2. Cada query filtra por ese owner y cada fila lleva `owner_id` explícito.
//   3. Falla cerrado: cuenta desconocida, sin secreto o firma distinta = 401,
//      con la misma respuesta en los tres casos (no se revela qué cuentas existen).
//   4. §1.26: los eventos de etiquetas (`contact.tag_*`) y de ejecuciones de
//      workflows (`workflow.run.*`) NO traen la cuenta. Para ésos el owner sale
//      del secreto con el que se validó la firma (cada conexión tiene el suyo),
//      y la ingesta sólo toca filas de las cuentas de ese owner. Nunca del body.
//
// Zernio exige 2xx en menos de 5 s y reintenta (hasta 7 veces) ante 5xx o
// timeout; los duplicados son normales, por eso la ingesta es idempotente.
// Nunca se loguea el body (son mensajes de personas) ni los secretos.

import { after, NextResponse, type NextRequest } from "next/server";

import { wakeThread } from "@/lib/chats/dm-signal";
import { asChats, type ConversationRow, type ChannelAccountRow, type ChannelSecretRow, type ChatChannel } from "@/lib/chats/db";
import { runChatAssistant } from "@/lib/chats/assistant";
import { ingestWebhookEvent, type AccountContext } from "@/lib/chats/ingest";
import { applyContactTagEvent, recordWorkflowRun, syncWorkflowTags } from "@/lib/chats/tags";
import { extractAccountId, isAccountlessEvent, parseWebhookEvent, verifySignature } from "@/lib/chats/webhook";
import { decrypt } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 30;

const MAX_BODY_BYTES = 1_000_000;
/** Para `webhook.test`, que no trae cuenta: se prueba contra los secretos de las cuentas, con tope. */
const MAX_TEST_SECRETS = 20;

const unauthorized = () => NextResponse.json({ error: "No autorizado." }, { status: 401 });

export async function POST(request: NextRequest) {
  const started = Date.now();
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Body demasiado grande." }, { status: 413 });
  }

  const signature = request.headers.get("x-zernio-signature");
  if (!signature) return unauthorized();

  const db = asChats(createAdminClient());
  const zernioAccountId = extractAccountId(rawBody);

  let existing: ConversationRow | undefined;
  let account: AccountContext | null = null;
  let accountKey: string | undefined;
  /** Para los eventos sin cuenta: las cuentas cuyo secreto validó la firma, con su API key cifrada. */
  let signedBy: Array<{ context: AccountContext; apiKeyEncrypted: string }> = [];

  try {
    if (zernioAccountId) {
      // Una lectura para la cuenta y su secreto. Verificar ambas claves antes de descifrar.
      type Secret = Pick<ChannelSecretRow, "owner_id" | "channel_account_id" | "webhook_secret_encrypted" | "api_key_encrypted">;
      type SignedAccount = Pick<ChannelAccountRow, "id" | "owner_id" | "team_id" | "channel" | "zernio_account_id">;
      // El join queda restringido a la cuenta. Nunca usar la fila antes de
      // verificar la firma y comprobar el owner, la cuenta y el hilo en la ingesta.
      const hint = JSON.parse(rawBody);
      const candidate = hint?.event === "message.received" ? hint.conversation?.platformConversationId : null;
      const join = typeof candidate === "string" && /^[a-zA-Z0-9_.:-]{1,256}$/.test(candidate);
      const columns = "id, owner_id, team_id, channel, zernio_account_id, channel_secrets(owner_id, channel_account_id, webhook_secret_encrypted, api_key_encrypted)";
      const lookup = (include: boolean) => {
        let query = db.from("channel_accounts").select(columns + (include ? ",conversations(*)" : ""))
          .eq("zernio_account_id", zernioAccountId);
        if (include) query = query.eq("conversations.zernio_conversation_id", candidate);
        return query.maybeSingle().overrideTypes<SignedAccount & { channel_secrets: Secret | Secret[] | null; conversations?: ConversationRow[] }, { merge: false }>();
      };
      const first = await lookup(join);
      const { data, error } = join && first.error ? await lookup(false) : first;
      if (error) return NextResponse.json({ error: "No se pudo consultar la cuenta." }, { status: 503 });
      if (!data) return unauthorized();
      const secrets = Array.isArray(data.channel_secrets) ? data.channel_secrets : [data.channel_secrets];
      const secretRow = secrets.find(row => row?.owner_id === data.owner_id && row.channel_account_id === data.id);
      if (!secretRow) return unauthorized();

      if (!verifySignature(rawBody, signature, decrypt(secretRow.webhook_secret_encrypted))) return unauthorized();
      existing = data.conversations?.[0];
      accountKey = secretRow.api_key_encrypted;

      account = {
        id: data.id,
        ownerId: data.owner_id,
        teamId: data.team_id,
        zernioAccountId: data.zernio_account_id,
        channel: data.channel,
      };
    } else {
      // Sin cuenta: el `webhook.test` del botón "Probar" y los eventos de §1.26 (etiquetas y
      // ejecuciones). Vale si la firma coincide con algún secreto, y ESE secreto dice de quién es.
      const { data: secrets } = await db
        .from("channel_secrets")
        .select("channel_account_id, owner_id, api_key_encrypted, webhook_secret_encrypted")
        .limit(MAX_TEST_SECRETS);
      const matching = (secrets ?? []).filter((row) => {
        try {
          return verifySignature(rawBody, signature, decrypt(row.webhook_secret_encrypted));
        } catch {
          return false;
        }
      });
      if (matching.length === 0) return unauthorized();

      // Un mismo secreto lo comparten las cuentas de UNA conexión, que es de un solo dueño.
      const ownerId = matching[0].owner_id;
      const mine = matching.filter((row) => row.owner_id === ownerId);
      const { data: accounts } = await db
        .from("channel_accounts")
        .select("id, owner_id, team_id, channel, zernio_account_id")
        .eq("owner_id", ownerId)
        .in(
          "id",
          mine.map((row) => row.channel_account_id),
        );
      signedBy = (accounts ?? []).map((row) => ({
        context: {
          id: row.id,
          ownerId: row.owner_id,
          teamId: row.team_id,
          zernioAccountId: row.zernio_account_id,
          channel: row.channel as ChatChannel,
        },
        apiKeyEncrypted: mine.find((secret) => secret.channel_account_id === row.id)?.api_key_encrypted ?? "",
      }));
    }
  } catch (error) {
    // APP_ENCRYPTION_KEY cambiada o secreto corrupto: error nuestro, que Zernio reintente.
    console.error("zernio webhook: no se pudo verificar la firma", error instanceof Error ? error.name : "error");
    return NextResponse.json({ error: "No se pudo verificar la firma." }, { status: 500 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const event = parseWebhookEvent(json);
  if (event.kind === "test") return NextResponse.json({ ok: true, test: true });
  if (event.kind === "invalid") {
    console.error("zernio webhook: payload inválido", event.event, event.reason);
    return NextResponse.json({ error: "Payload inválido." }, { status: 422 });
  }
  if (event.kind === "ignored") return NextResponse.json({ ok: true, ignored: event.event });

  if (isAccountlessEvent(event)) {
    // Con cuenta en el body también sirve (por si Zernio la agrega): se usa esa y su secreto.
    const contexts = account ? [account] : signedBy.map((entry) => entry.context);
    if (contexts.length === 0) return unauthorized();
    const encrypted = accountKey ?? signedBy.find(entry => entry.apiKeyEncrypted)?.apiKeyEncrypted;
    let result;
    try {
      if (event.kind === "contact_tags") {
        result = await applyContactTagEvent(db, contexts, decrypt(encrypted ?? ""), event.contactId);
      } else {
        // El registro de atribución puede ser un no-op para un flujo externo.
        const [run, tags] = await Promise.all([
          recordWorkflowRun(db, contexts, event),
          event.status === "running" ? null : syncWorkflowTags(db, contexts, decrypt(encrypted ?? ""), event),
        ]);
        result = !run.ok ? run : tags && !tags.ok ? tags : { ok: true as const, changed: run.changed || !!tags?.changed };
      }
    } catch {
      return NextResponse.json({ error: "No se pudo sincronizar el evento." }, { status: 503 });
    }
    if (!result.ok) {
      console.error("zernio webhook: no se pudo procesar", event.kind, result.error);
      return NextResponse.json({ error: result.error }, { status: 500 });
    }
    return NextResponse.json({ ok: true, changed: result.changed });
  }

  if (!account) return unauthorized();

  const verified = Date.now();
  const result = await ingestWebhookEvent(db, account, event, {
    existing,
    saved(id, createdAt) {
      if (event.kind !== "message" || account?.channel !== "INSTAGRAM") return;
      const upstream = started - Date.parse(event.message.occurredAt);
      const storage = Date.parse(createdAt) - started;
      console.info("inbox.saved", { upstream, storage, verifyMs: verified - started,
        insertMs: Date.now() - verified, joined: !!existing, region: process.env.VERCEL_REGION });
      // Comenzar de inmediato, en paralelo con el enlace al lead y la actualización del hilo.
      const signal = wakeThread(db, id, upstream, storage).catch(() => console.warn("inbox.signal failed"));
      after(() => signal);
    },
  });
  if (event.kind === "message") {
    console.info("inbox.webhook", {
      direction: event.message.direction, receivedAfterMs: started - Date.parse(event.message.occurredAt),
      ingestMs: Date.now() - started, outcome: result.ok ? result.changed ? "saved" : "duplicate" : "error",
    });
  }
  if (!result.ok) {
    console.error("zernio webhook: no se pudo procesar", event.kind, result.error);
    return NextResponse.json({ error: result.error }, { status: 500 });
  }
  if (event.kind === "message" && account.channel === "INSTAGRAM" && event.message.contentSource) {
    const source = event.message.contentSource;
    const { error } = await db.rpc("record_instagram_content_message", {
      p_account: account.id,
      p_owner: account.ownerId,
      p_conversation: event.conversation.zernioConversationId,
      p_message: event.message.platformMessageId,
      p_kind: source.kind,
      p_provider_id: source.id,
      p_execution: source.executionId,
    });
    if (error) {
      console.error("zernio webhook: no se pudo registrar el origen del mensaje", error.code);
      return NextResponse.json({ error: "No se pudo registrar el origen del mensaje." }, { status: 500 });
    }
  }
  if (event.kind === "message" && result.conversationId && account.channel === "INSTAGRAM") {
    const scope = { id: result.conversationId, ownerId: account.ownerId, accountId: account.id };
    after(async () => {
      // El mensaje puede llegar después del evento del flujo, cuando aún no existía el hilo.
      if (event.conversation.contactId && accountKey && account &&
        (event.message.origin === "AUTOMATIZACION" || event.message.direction === "IN")) {
        try {
          const synced = await applyContactTagEvent(db, [account], decrypt(accountKey), event.conversation.contactId);
          if (!synced.ok) console.warn("zernio: etiquetas pendientes de conciliación");
        } catch {
          console.warn("zernio: no se pudieron consultar etiquetas");
        }
      }
      await runChatAssistant(db, scope).catch(() => undefined);
    });
  }
  return NextResponse.json({ ok: true, changed: result.changed });
}
