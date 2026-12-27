"use client";

import { useEffect, useRef, useState } from "react";
import { pollDelay, type Connection } from "@/lib/chats/latency";
import { createClient } from "@/lib/supabase/client";

import { asChats } from "@/lib/chats/db";
import { checkDelay, liveCursor } from "@/lib/chats/live-thread";
import type { ThreadMessage } from "@/lib/chats/inbox";

type Handlers = {
  active: string | null;
  topic?: string;
  diagnostics: (text: string) => void;
  signal: (upstream: number, storage: number) => void;
  messages?: ThreadMessage[];
  reconcile: (id: string) => void;
  onConversation: (row: Record<string, unknown>) => void;
  onMessage: (row: Record<string, unknown>, source: string) => void;
  onResync: (full?: boolean) => void;
};

const pg = { config: { postgres_changes_options: { wait: true, timeout: 8000 } } };
export function useInboxRealtime(handlers: Handlers) {
  const latest = useRef(handlers);
  const [connection, setConnection] = useState<Connection>("connecting");
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    const supabase = createClient();
    let closed = false;
    let joined = false;
    let subscribed = false;
    function status(next: Connection) {
      if (!closed) setConnection(navigator.onLine ? next : "offline");
    }
    function resync() {
      if (!closed && document.visibilityState === "visible" && navigator.onLine) latest.current.onResync(true);
    }
    const channel = supabase
      .channel("inbox_changes:" + crypto.randomUUID(), pg)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, (payload) => {
        if (!closed && "id" in payload.new) latest.current.onMessage(payload.new as Record<string, unknown>, "Realtime general");
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, (payload) => {
        if (!closed && "id" in payload.new) latest.current.onConversation(payload.new as Record<string, unknown>);
      })
      .subscribe((event) => {
        subscribed = event === "SUBSCRIBED";
        status(subscribed ? "live" : "recovering");
        if (subscribed && joined) resync();
        if (subscribed) joined = true;
      });
    function offline() {
      subscribed = false;
      status("offline");
    }
    function online() {
      status(subscribed ? "live" : "recovering");
      resync();
    }
    if (!navigator.onLine) offline();
    resync();
    document.addEventListener("visibilitychange", resync);
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      void supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const delay = pollDelay(connection);
    if (!delay) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) latest.current.onResync();
    }, delay);
    return () => clearInterval(timer);
  }, [connection]);
  const active = handlers.active;
  const topic = handlers.topic;
  useEffect(() => {
    if (!active) return;
    const client = createClient();
    const db = asChats(client);
    let closed = false;
    let errors = 0;
    let timer: ReturnType<typeof setTimeout>;
    let reconcileTimer: ReturnType<typeof setTimeout>;
    let pending: AbortController | undefined;
    function reconcile() {
      clearTimeout(reconcileTimer);
      reconcileTimer = setTimeout(() => {
        if (!closed && latest.current.active === active) latest.current.reconcile(active!);
      }, 500);
    }
    let inserts = 0;
    let wakePending = false;
    let lastWake = 0;
    const channel = client.channel("dm:" + crypto.randomUUID(), pg)
      .on("system", {}, event => {
        if (!closed && event.status === "error") latest.current.diagnostics("Error de replicación");
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "conversation_id=eq." + active }, ({ new: row }) => {
        if (closed || latest.current.active !== active || row.conversation_id !== active) return;
        latest.current.diagnostics("INSERT recibidos: " + ++inserts);
        latest.current.onMessage(row, "Realtime del chat");
      }).subscribe((state, error) => {
        if (closed) return;
        const reason = /RealtimeDisabledForConfiguration|PostgresChangesSubscribeTimeout|Unauthorized|InvalidJWT/i.exec(error?.message ?? "")?.[0];
        latest.current.diagnostics(state === "SUBSCRIBED" ? "Suscripción confirmada · INSERT recibidos: " + inserts : reason ?? state);
      });
    // Un aviso sólo despierta una lectura autenticada. No confiar en el
    // contenido de Broadcast para modificar el hilo ni para elegir la consulta.
    const wake = topic ? client.channel(topic).on("broadcast", { event: "wake" }, ({ payload }) => {
      if (closed || latest.current.active !== active || document.visibilityState !== "visible") return;
      if (Date.now() - lastWake < 150) return;
      lastWake = Date.now();
      if ([payload?.upstream, payload?.storage].every(v => Number.isSafeInteger(v) && v >= 0 && v < 86400000)) {
        latest.current.signal(payload.upstream, payload.storage);
      }
      wakePending = true;
      if (!pending) void check();
    }).subscribe() : null;

    // La suscripción puede estar abierta sin recibir INSERT. Consultar solo el
    // delta del hilo visible con RLS, sin invocar a Zernio ni recorrer la lista.
    async function check() {
      clearTimeout(timer);
      if (closed || pending || !navigator.onLine || document.visibilityState !== "visible") return;
      const notified = wakePending;
      wakePending = false;
      const controller = new AbortController();
      pending = controller;
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const messages = latest.current.messages;
        if (!messages || latest.current.active !== active) return;
        const cursor = liveCursor(messages);
        let query = db.from("messages")
          .select("conversation_id,id,direction,origin,sent_by,body,attachments,delivery_status,standby,edited,deleted,occurred_at,created_at,updated_at")
          .eq("conversation_id", active!).eq("direction", "IN");
        if (cursor) query = query.gte("occurred_at", cursor.since).not("id", "in", "(" + cursor.ids.join(",") + ")");
        const { data, error } = await query.order("occurred_at", { ascending: false }).limit(12).abortSignal(controller.signal);
        if (closed || latest.current.active !== active) return;
        if (error) { errors++; return; }
        errors = 0;
        for (const row of (data ?? []).reverse()) {
          if (latest.current.messages?.some(m => m.id === row.id)) continue;
          latest.current.onMessage(row, notified ? "Realtime · aviso del webhook" : "Respaldo directo");
          reconcile();
        }
      } catch {
        errors++;
      } finally {
        pending = undefined;
        clearTimeout(timeout);
        if (!closed) timer = setTimeout(check, wakePending ? 0 : checkDelay(errors));
      }
    }
    timer = setTimeout(check, checkDelay(0));
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      closed = true;
      clearTimeout(timer);
      clearTimeout(reconcileTimer);
      pending?.abort();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
      if (wake) void client.removeChannel(wake);
      void client.removeChannel(channel);
    };
  }, [active, topic]);
  return connection;
}
