import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { pilotModelRequest, pilotProposal } from "@/lib/chats/assistant-review";
import { asChats } from "@/lib/chats/db";
import { isChatPilot, pilotAutoReplyEnabled, pilotRevision, pilotTrialChatIds, pilotUnattendedInbound } from "@/lib/chats/pilot";
import { pilotConversations, readPilotCandidates, readPilotMessages, readPilotResource } from "@/lib/chats/pilot-data";
import { deliverPilotReply } from "@/lib/chats/pilot-delivery";
import { finalizePilotReview, pilotReviewContext } from "@/lib/chats/pilot-review-context";
import { readPilotFeedback } from "@/lib/chats/pilot-training-store";
import { safeEqual } from "@/lib/crypto";
import type { Database } from "@/lib/supabase/database.types";

const messageId = z.uuid();
const submission = z.object({ chatId: z.uuid().optional(), messageId, review: pilotProposal, holdForTeam: z.boolean().optional() });
const ZERNIO_HEAD_START_MS = 25_000;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function readScope(request: Request) {
  const chatIds = pilotTrialChatIds();
  const { CHAT_PILOT_INSTAGRAM_HANDLE: handle,
    CHAT_PILOT_HUB_TOKEN: token, CHAT_PILOT_HUB_READ_KEY: key, NEXT_PUBLIC_SUPABASE_URL: url } = process.env;
  if (!isChatPilot() || !chatIds.length || chatIds.length > 100 || !handle || !token || !key || !url) return reply(null, 404);
  if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${token}`)) return reply(null, 401);
  const origin = new URL(url).origin;
  const db = asChats(createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch(input, init) {
        const target = new URL(input instanceof Request ? input.url : input);
        const method = init?.method ?? (input instanceof Request ? input.method : "GET");
        if (target.origin !== origin || !target.pathname.startsWith("/rest/v1/") || method !== "GET") {
          throw new Error("El puente de Instagram solo permite lecturas.");
        }
        return fetch(input, { ...init, cache: "no-store", redirect: "error" });
      },
    },
  }));
  const { data: account, error } = await db.from("channel_accounts").select("id,zernio_account_id")
    .eq("channel", "INSTAGRAM").eq("status", "ACTIVA").eq("handle", handle).maybeSingle();
  if (error) return reply(null, 503);
  if (!account) return reply(null, 404);
  return { db, account, chatIds };
}

async function readSnapshot(scope: Exclude<Awaited<ReturnType<typeof readScope>>, Response>, expectedId: string | null, requestedChat?: string | null) {
  const { db, account, chatIds } = scope;
  const chatId = requestedChat ?? chatIds[0];
  if (!chatIds.includes(chatId)) return reply(null, 404);
  const { data: chat, error: chatError } = await pilotConversations(db, account.id).eq("id", chatId).maybeSingle();
  if (chatError) return reply(null, 503);
  if (!chat) return reply(null, 404);
  const { messages, error: messageError } = await readPilotMessages(db, chat.id, expectedId ? 24 : 8);
  if (messageError) return reply(null, 503);
  const turn = pilotUnattendedInbound(chat, messages, Date.now());
  const autoReply = Boolean(turn && pilotAutoReplyEnabled(chatId, turn.inbound.occurred_at));
  if (!expectedId) {
    const ready = turn && (!autoReply || Date.now() - Date.parse(turn.inbound.occurred_at) >= ZERNIO_HEAD_START_MS);
    return reply({ chatId, messageId: ready ? turn.inbound.id : null, autoReply });
  }
  if (!turn || turn.inbound.id !== expectedId) return reply(null, 409);

  const [resource, feedback] = await Promise.all([
    readPilotResource(db, account.id, chat.source_automation_id),
    readPilotFeedback(account.id),
  ]);
  const context = await pilotReviewContext(db, account.id, "hub-pilot", chat, messages, resource, feedback, true);
  const lastHumanReplyAt = messages.findLast((message) => message.direction === "OUT" && ["CRM", "APP"].includes(message.origin))?.occurred_at;
  return {
    chatId, turn, context, autoReply, lastHumanReplyAt, revision: pilotRevision(chat),
    autoReplySince: autoReply ? process.env.CHAT_PILOT_AUTO_REPLY_FROM : undefined,
  };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const expected = params.get("message");
  if (expected && !messageId.safeParse(expected).success) return reply(null, 400);
  const scope = await readScope(request);
  if (scope instanceof Response) return scope;
  if (params.get("candidates") === "1") {
    const { candidates, error } = await readPilotCandidates(scope.db, scope.account.id, scope.chatIds, Date.now());
    const ready = candidates.flatMap(({ chatId, messageId: id, inboundAt }) => {
      const autoReply = pilotAutoReplyEnabled(chatId, inboundAt);
      return !autoReply || Date.now() - Date.parse(inboundAt) >= ZERNIO_HEAD_START_MS
        ? [{ chatId, messageId: id, autoReply }] : [];
    });
    return error ? reply(null, 503) : reply(ready);
  }
  const snapshot = await readSnapshot(scope, expected, params.get("chat"));
  if (snapshot instanceof Response) return snapshot;
  return reply({
    chatId: snapshot.chatId, messageId: snapshot.turn.inbound.id,
    autoReply: snapshot.autoReply, autoReplySince: snapshot.autoReplySince, lastHumanReplyAt: snapshot.lastHumanReplyAt,
    request: pilotModelRequest({ ...snapshot.context, zernioRespondioAlUltimoDM: snapshot.turn.alreadyAnswered }),
  });
}

export async function POST(request: Request) {
  const data = submission.safeParse(await request.json().catch(() => null));
  if (!data.success) return reply(null, 400);
  const scope = await readScope(request);
  if (scope instanceof Response) return scope;
  const snapshot = await readSnapshot(scope, data.data.messageId, data.data.chatId);
  if (snapshot instanceof Response) return snapshot;
  const review = finalizePilotReview(data.data.review, snapshot.revision, snapshot.turn.inbound, snapshot.context, snapshot.turn);
  if (!snapshot.autoReply) return reply(review);

  const holdForTeam = data.data.holdForTeam === true;
  const delivery = await deliverPilotReply(scope.db, scope.account, snapshot.chatId, snapshot.turn, review, holdForTeam);
  return reply({ ...review, delivery, meetingEvidence: holdForTeam || !review.tags.includes("agenda") ? null : review.meetingEvidence });
}
