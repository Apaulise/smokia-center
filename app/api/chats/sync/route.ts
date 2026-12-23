import { isAllowedEmail } from "@/lib/auth/allowlist";
import { loadConversationList, markConversationRead, pollInboxNow } from "@/lib/chats/actions";
import { getCurrentUser } from "@/lib/supabase/server";

const headers = { "Cache-Control": "private, no-store" };

async function authorized() {
  const user = await getCurrentUser();
  return user && isAllowedEmail(user.email);
}

// El sondeo va por fetch. Las Server Actions del compositor tienen su propia cola.
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("x-inbox-sync") !== "1") return new Response(null, { status: 403 });
  if (!await authorized()) return new Response(null, { status: 401 });
  const read = new URL(request.url).searchParams.get("read");
  if (read) {
    await markConversationRead(read);
    return new Response(null, { status: 204, headers });
  }
  return Response.json(await pollInboxNow(), { headers });
}

export async function GET(request: Request) {
  const received = Date.now();
  if (!await authorized()) return new Response(null, { status: 401 });
  const params = new URL(request.url).searchParams;
  const scope = params.get("scope") === "archivadas" ? "archivadas" : "activas";
  const version = params.get("version") ?? undefined;
  const list = await loadConversationList(scope, version);
  const response = Response.json(list, { headers });
  response.headers.set("X-Inbox-Received", String(received));
  response.headers.set("X-Inbox-Sent", String(Date.now()));
  return response;
}
