import { isAllowedEmail } from "@/lib/auth/allowlist";
import { loadConversationList, markConversationRead, pollInboxNow } from "@/lib/chats/actions";
import { asChats } from "@/lib/chats/db";
import { changeConversationTags, chatOnHold, refreshConversationTags, listQuickReplies } from "@/lib/chats/inbox-actions";
import { createClient, getCurrentUser } from "@/lib/supabase/server";

const headers = { "Cache-Control": "private, no-store" };

async function authorized() {
  const user = await getCurrentUser();
  return user && isAllowedEmail(user.email);
}

// El sondeo va por fetch. Las Server Actions del compositor tienen su propia cola.
export async function POST(request: Request) {
  // Next normaliza 127.0.0.1 a localhost al construir request.url. Exigir siempre el host real del navegador.
  const host = request.headers.get("host");
  if (!host || request.headers.get("origin") !== new URL(request.url).protocol + "//" + host ||
      request.headers.get("x-inbox-sync") !== "1") return new Response(null, { status: 403 });
  if (!await authorized()) return new Response(null, { status: 401 });
  const params = new URL(request.url).searchParams;
  const read = params.get("read");
  if (params.has("tags")) {
    const conversationId = params.get("tags") ?? "";
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object") return new Response(null, { status: 400 });
    return Response.json(input.refresh === true ? await refreshConversationTags(conversationId)
      : await changeConversationTags({ conversationId, add: input.add, remove: input.remove }), { headers });
  }
  if (read) {
    const status = await markConversationRead(read, params.get("seen"));
    return new Response(null, { status, headers });
  }
  return Response.json(await pollInboxNow(), { headers });
}

export async function GET(request: Request) {
  const received = Date.now();
  if (!await authorized()) return new Response(null, { status: 401 });
  const params = new URL(request.url).searchParams;
  if (params.has("hold")) return Response.json(await chatOnHold(params.get("hold") ?? ""), { headers });
  if (params.has("extras")) {
    const db = asChats(await createClient());
    const [replies, { data }] = await Promise.all([
      listQuickReplies().catch(() => ({ ready: false, items: [] })),
      db.from("content_automations").select("id, stage, keywords, permalink, resource_title")
        .order("created_at", { ascending: false }).limit(200),
    ]);
    return Response.json({ replies, automations: (data ?? []).map(({ resource_title, ...row }) =>
      ({ ...row, resourceTitle: resource_title })) }, { headers });
  }
  const scope = params.get("scope") === "archivadas" ? "archivadas" : "activas";
  const version = params.get("version") ?? undefined;
  const list = await loadConversationList(scope, version, params.get("since") ?? undefined);
  const response = Response.json(list, { headers });
  response.headers.set("X-Inbox-Received", String(received));
  response.headers.set("X-Inbox-Sent", String(Date.now()));
  return response;
}
