"use client";

import { useEffect, useRef, useState } from "react";
import { pollDelay, type Connection } from "@/lib/chats/latency";
import { createClient } from "@/lib/supabase/client";

type Handlers = {
  onConversation: (row: Record<string, unknown>) => void;
  onMessage: (row: Record<string, unknown>) => void;
  onResync: (full?: boolean) => void;
};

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
      .channel("inbox_changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, (payload) => {
        if (!closed && "id" in payload.new) latest.current.onMessage(payload.new as Record<string, unknown>);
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
  return connection;
}
