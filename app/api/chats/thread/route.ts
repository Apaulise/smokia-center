import { z } from "zod";
import { isAllowedEmail } from "@/lib/auth/allowlist";
import { getConversationDetail } from "@/lib/chats/queries";
import { getCurrentUser } from "@/lib/supabase/server";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const id = z.uuid().safeParse(new URL(request.url).searchParams.get("c"));
  if (!id.success) return Response.json(null, { status: 400, headers: noStore });
  const user = await getCurrentUser();
  if (!user || !isAllowedEmail(user.email)) return Response.json(null, { status: 401, headers: noStore });
  const thread = await getConversationDetail(id.data);
  return Response.json(thread, { status: thread ? 200 : 404, headers: noStore });
}
