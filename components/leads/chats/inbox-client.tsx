"use client";

import { ArrowLeft, MessageSquare } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";

import { AudioRecorderDialog } from "@/components/leads/chats/audio-recorder";
import { ChatThread, type ThreadState } from "@/components/leads/chats/chat-thread";
import { ContactPanel, type AutomationSummary } from "@/components/leads/chats/contact-panel";
import { ConversationList } from "@/components/leads/chats/conversation-list";
import type { ComposerQuickReplies } from "@/components/leads/chats/message-composer";
import { useInboxMetrics } from "@/components/leads/chats/inbox-metrics";
import { useInboxRealtime } from "@/components/leads/chats/use-inbox-realtime";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { type pollInboxNow, type SendResult, loadOlderMessages, sendChatAttachment, sendChatText, setConversationArchived } from "@/lib/chats/actions";
import type { TagLabelRow } from "@/lib/chats/db";
import { previewOf } from "@/lib/chats/format";
import { applyConversationChange, filterCounts, filterItems, sortItems, tagsInUse, upsertThreadMessage, type ThreadMessage } from "@/lib/chats/inbox";
import { createTextQuickReply, deleteQuickReply, listQuickReplies, markQuickReplyUsed, renameQuickReply } from "@/lib/chats/inbox-actions";
import type { ChatMessageView, ConversationDetail, ConversationFilter, ConversationListItem, ConversationScope, InboxList } from "@/lib/chats/queries";
import { uploadFileQuickReply } from "@/lib/chats/quick-reply-upload";
import { fileKindOf, type QuickReplyView } from "@/lib/chats/quick-replies";
import { filterTags, labelMap } from "@/lib/chats/tag-view";
import { replyWindow } from "@/lib/chats/window";
import { createClient } from "@/lib/supabase/client";
import { reconcileList, reconcileRow } from "@/lib/chats/reconcile";
import { cn } from "@/lib/utils";

// El visto local no debe bloquear el envío de un DM en la cola de Server Actions.
async function markConversationRead(id: string, seen: string) {
  for (const delay of [0, 500, 1800]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const response = await fetch("/api/chats/sync?" + new URLSearchParams({ read: id, seen }), {
      method: "POST", headers: { "x-inbox-sync": "1" }, signal: AbortSignal.timeout(6000),
    }).catch(() => null);
    if (response && response.status < 500) return response.status;
  }
  return 503;
}

// Sólo en memoria. Los hilos se revalidan al abrir, sin conservar adjuntos ni envíos locales.
const recent = new Map<string, { at: number; thread: ThreadState }>();
const confirmedReads = new Map<string, string>();
let owner = "";
let watchingSession = false;
function watchSession(key: string) {
  if (owner !== key) { recent.clear(); confirmedReads.clear(); }
  owner = key;
  if (watchingSession) return;
  watchingSession = true;
  createClient().auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || (session && !owner.startsWith('["' + session.user.id + '"'))) {
      recent.clear();
      confirmedReads.clear();
      owner = "";
    }
  });
}

const FILTER_VALUES: ConversationFilter[] = ["todas", "sin_leer", "por_responder", "ventana", "seguimiento", "archivadas"];
const PANEL_KEY = "smokia.chats.panel";
const WIDE_INBOX = "(min-width: 80rem)";

function subscribeWideInbox(onChange: () => void) {
  const media = window.matchMedia(WIDE_INBOX);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function isWideInbox() {
  return window.matchMedia(WIDE_INBOX).matches;
}
/**
 * Las vistas previas de audios y archivos guardados son URLs firmadas que
 * vencen a la hora (`PREVIEW_TTL_S`, inbox-actions.ts). Pasado este tiempo, al
 * abrir el panel se piden de nuevo: con Chats abierto toda la tarde, escuchar
 * un audio o ver una miniatura sigue funcionando.
 */
const PREVIEW_REFRESH_MS = 45 * 60_000;
const MESSAGE_KEYS: Array<keyof ChatMessageView> = ["id", "direction", "origin", "sent_by", "body", "attachments", "delivery_status", "standby", "edited", "deleted", "occurred_at", "created_at", "updated_at"];

type UrlState = { c: string | null; f: ConversationFilter; q: string; t: string | null };

function readUrl(): UrlState {
  const params = new URLSearchParams(window.location.search);
  const f = params.get("f") as ConversationFilter | null;
  return {
    c: params.get("c"),
    f: f && FILTER_VALUES.includes(f) ? f : "todas",
    q: params.get("q") ?? "",
    t: params.get("t"),
  };
}

function urlFor(state: UrlState): string {
  const params = new URLSearchParams();
  if (state.c) params.set("c", state.c);
  if (state.f !== "todas") params.set("f", state.f);
  if (state.q) params.set("q", state.q);
  if (state.t) params.set("t", state.t);
  const query = params.toString();
  return query ? `/leads/chats?${query}` : "/leads/chats";
}

function toMessage(row: Record<string, unknown>): ThreadMessage | null {
  if (typeof row.id !== "string" || typeof row.occurred_at !== "string") return null;
  const message: Record<string, unknown> = {};
  for (const key of MESSAGE_KEYS) message[key] = row[key] ?? null;
  message.standby = row.standby === true;
  message.edited = row.edited === true;
  message.deleted = row.deleted === true;
  message.attachments = row.attachments ?? [];
  return message as unknown as ThreadMessage;
}

/** Junta lo que vino del servidor con lo que había: conserva lo cargado con "Ver anteriores" y los optimistas. */
function mergeThread(previous: ThreadState | undefined, detail: ConversationDetail): ThreadState {
  let messages = detail.messages as ThreadMessage[];
  let hasOlder = detail.hasOlder;
  if (previous) {
    const cached = new Map(previous.messages.map(m => [m.id, m]));
    messages = messages.map(m => {
      const prior = cached.get(m.id);
      return prior && Date.parse(prior.updated_at) > Date.parse(m.updated_at) ? prior : m;
    });
    const ids = new Set(messages.map((message) => message.id));
    const oldestFresh = messages[0] ? Date.parse(messages[0].occurred_at) : Number.POSITIVE_INFINITY;
    const older = previous.messages.filter((message) => !message.local && !ids.has(message.id) && Date.parse(message.occurred_at) < oldestFresh);
    if (older.length > 0) {
      messages = [...older, ...messages];
      hasOlder = previous.hasOlder;
    }
    // Una lectura iniciada antes de un evento Realtime no debe borrar el DM que acaba de entrar.
    for (const local of previous.messages) {
      if (local.local || (!ids.has(local.id) && Date.parse(local.occurred_at) >= oldestFresh)) messages = upsertThreadMessage(messages, local);
    }
  }
  return { detail, messages, hasOlder };
}

/**
 * La bandeja de chats como isla de cliente (§1.26). Todo lo que hace que se
 * sienta lenta lo resuelve acá sin volver a pedir la pantalla:
 *  · elegir un chat cambia el estado y la URL (`pushState`), no navega;
 *  · los hilos quedan en memoria y se precargan al pasar el mouse;
 *  · enviar, archivar, marcar leído, etiquetar y agendar son optimistas;
 *  · Realtime parcha la fila o el mensaje que cambió.
 * El servidor sigue siendo la fuente de verdad: cada hilo se revalida al
 * abrirlo y la lista se vuelve a pedir al reconectarse o cada 20 s (10 s si se cae Realtime).
 */
export function InboxClient({
  initial,
  initialDetail,
  initialFilter,
  initialSearch,
  initialTag,
  initialSelectedId,
  labels: labelRows,
  cacheKey,
  currentUserId,
}: {
  initial: InboxList;
  initialDetail: ConversationDetail | null;
  initialFilter: ConversationFilter;
  initialSearch: string;
  initialTag: string | null;
  initialSelectedId: string | null;
  labels: TagLabelRow[];
  cacheKey: string;
  currentUserId: string;
}) {
  const [activeItems, setActiveItems] = useState<ConversationListItem[]>(() => (initialFilter === "archivadas" ? [] : initial.items));
  const [archivedItems, setArchivedItems] = useState<ConversationListItem[] | null>(() => (initialFilter === "archivadas" ? initial.items : null));
  const [listErrors, setListErrors] = useState<Partial<Record<ConversationScope, boolean>>>({
    [initialFilter === "archivadas" ? "archivadas" : "activas"]: initial.incomplete,
  });
  const [sync, setSync] = useState<Awaited<ReturnType<typeof pollInboxNow>> | null>(null);
  const [extrasReady, setExtrasReady] = useState(initial.extrasReady);
  const [filter, setFilter] = useState<ConversationFilter>(initialFilter);
  const [search, setSearch] = useState(initialSearch);
  const deferredSearch = useDeferredValue(search);

  const [pendingTags, setPendingTags] = useState<Record<string, string[]>>({});
  const [tag, setTag] = useState<string | null>(initialTag);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [threads, setThreads] = useState<Record<string, ThreadState>>(() => (initialDetail ? { [initialDetail.conversation.id]: mergeThread(undefined, initialDetail) } : {}));
  const thread = selectedId ? threads[selectedId] : undefined;
  const metrics = useInboxMetrics(selectedId, thread?.messages);
  const { record, calibrate } = metrics;
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [missing, setMissing] = useState<Set<string>>(() => new Set(initialSelectedId && !initialDetail ? [initialSelectedId] : []));
  const [threadErrors, setThreadErrors] = useState<Set<string>>(() => new Set());
  const wideInbox = useSyncExternalStore(subscribeWideInbox, isWideInbox, () => false);
  const [desktopPanelOpen, setDesktopPanelOpen] = useState(true);
  const [overlayConversation, setOverlayConversation] = useState<string | null>(null);
  const panelOpen = wideInbox ? desktopPanelOpen : selectedId !== null && overlayConversation === selectedId;
  const [quickReplies, setQuickReplies] = useState<QuickReplyView[]>([]);
  const [automations, setAutomations] = useState<AutomationSummary[]>([]);
  const [quickReady, setQuickReady] = useState(false);
  const [partial, setPartial] = useState(initial.preview ? (initialFilter === "archivadas" ? "archivadas" : "activas") : null);
  const seen = useRef(new Map<string, string>());
  const [readErrors, setReadErrors] = useState<Set<string>>(() => new Set());
  const cursors = useRef<Partial<Record<ConversationScope, { since: string; fullAt: number }>>>({});
  // Cuándo se firmaron las URLs de las vistas previas: al cargar la pantalla (lo marca un efecto al montar).
  const previewsSignedAt = useRef(0);
  const refreshingPreviews = useRef(false);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [listLoading, startListLoading] = useTransition();

  useEffect(() => {
    watchSession(cacheKey);
    // Al volver desde otro panel, Next puede reutilizar la vista previa anterior al visto.
    if (!confirmedReads.size) return;
    const markers = new Map(confirmedReads);
    for (const [id, marker] of markers) seen.current.set(id, marker);
    const restore = (rows: ConversationListItem[]) => rows.map(row => reconcileRow(undefined, row, markers.get(row.id)));
    queueMicrotask(() => {
      setActiveItems(restore);
      setArchivedItems(rows => rows && restore(rows));
    });
  }, [cacheKey]);
  useEffect(() => {
    if (!selectedId || !thread || owner !== cacheKey || !currentUserId) return;
    recent.delete(selectedId);
    if (thread.messages.some(m => m.local || !Array.isArray(m.attachments) || m.attachments.length)) return;
    recent.set(selectedId, { at: Date.now(), thread });
    if (recent.size > 12) recent.delete(recent.keys().next().value!);
  }, [selectedId, thread, cacheKey, currentUserId]);

  const fetchedAt = useRef(new Map<string, number>());
  const inflight = useRef(new Map<string, Promise<void>>());
  const searchRef = useRef<HTMLInputElement>(null);
  const inboxRef = useRef<HTMLDivElement>(null);
  // En redes lentas el input del HTML inicial ya admite texto antes de la hidratación.
  useLayoutEffect(() => {
    const typed = searchRef.current?.value;
    if (typed !== undefined && typed !== initialSearch) {
      queueMicrotask(() => setSearch(current => current === initialSearch ? typed.slice(0, 60) : current));
    }
  }, [initialSearch]);
  const labels = useMemo(() => labelMap(labelRows), [labelRows]);
  const automationById = useMemo(() => new Map(automations.map((automation) => [automation.id, automation])), [automations]);

  useEffect(() => {
    const frame = inboxRef.current?.parentElement;
    const viewport = window.visualViewport;
    if (!selectedId || !frame || !viewport) return;
    const resize = () => {
      if (viewport.scale === 1) frame.style.setProperty("--lm-chat-viewport", `${viewport.height}px`);
      else frame.style.removeProperty("--lm-chat-viewport");
    };
    resize();
    viewport.addEventListener("resize", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      frame.style.removeProperty("--lm-chat-viewport");
    };
  }, [selectedId]);

  const scope: ConversationScope = filter === "archivadas" ? "archivadas" : "activas";
  const scopeItems = useMemo(() => (scope === "archivadas" ? (archivedItems ?? []) : activeItems), [scope, archivedItems, activeItems]);

  // La hora avanza sola: "quedan 3 h" y "Te toca" no se quedan congelados.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // El panel recuerda si lo cerraste (sólo una comodidad de este navegador).
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (window.localStorage.getItem(PANEL_KEY) === "cerrado") setDesktopPanelOpen(false);
    } catch {
      // Sin storage: queda abierto.
    }
  }, []);

  function togglePanel() {
    if (!wideInbox) {
      setOverlayConversation(panelOpen ? null : selectedId);
      return;
    }
    setDesktopPanelOpen((open) => {
      try {
        window.localStorage.setItem(PANEL_KEY, open ? "cerrado" : "abierto");
      } catch {
        // Sin storage no se recuerda; no pasa nada.
      }
      return !open;
    });
  }

  // ── Lista ──────────────────────────────────────────────────────────────────

  const updateItems = useCallback((targetScope: ConversationScope, update: (items: ConversationListItem[]) => ConversationListItem[]) => {
    if (targetScope === "archivadas") setArchivedItems((items) => (items ? update(items) : items));
    else setActiveItems(update);
  }, []);

  /** Cambia una conversación en las dos listas y en su hilo, si está en memoria. */
  const versions = useRef<Partial<Record<ConversationScope, string>>>({
    [initialFilter === "archivadas" ? "archivadas" : "activas"]: initial.incomplete ? undefined : initial.version,
  });
  const patchConversation = useCallback((id: string, patch: Partial<ConversationListItem>) => {
    versions.current = {};
    const applyPatch = (item: ConversationListItem) => patch.tags_synced_at && item.tags_synced_at &&
      Date.parse(item.tags_synced_at) > Date.parse(patch.tags_synced_at) ? item : { ...item, ...patch };
    const apply = (items: ConversationListItem[]) => items.map((item) => (item.id === id ? applyPatch(item) : item));
    setActiveItems(apply);
    setArchivedItems((items) => (items ? apply(items) : items));

    setThreads((current) => {
      const thread = current[id];
      if (!thread) return current;
      const conversation = applyPatch(thread.detail.conversation);
      return { ...current, [id]: { ...thread, detail: { ...thread.detail, conversation, window: replyWindow(conversation.last_inbound_at) } } };
    });
  }, []);

  const listRequests = useRef(new Map<ConversationScope, AbortController>());
  const reloadList = useCallback(
    (targetScope: ConversationScope = scope, full = true) => {
      startListLoading(async () => {
        listRequests.current.get(targetScope)?.abort();
        const controller = new AbortController();
        listRequests.current.set(targetScope, controller);
        const generation = versions.current;
        const params = new URLSearchParams({ scope: targetScope, version: generation[targetScope] ?? "" });
        const start = Date.now();
        const cursor = cursors.current[targetScope];
        if (!full && cursor && start - cursor.fullAt < 120_000) params.set("since", cursor.since);
        let received = 0;
        const result: InboxList | "unchanged" | null = await fetch("/api/chats/sync?" + params, {
          cache: "no-store", signal: controller.signal,
        }).then(res => {
          if (!res.ok) return null;
          received = Number(res.headers.get("X-Inbox-Received"));
          calibrate(start, res);
          return res.json();
        }).catch(() => null);
        if (controller.signal.aborted) return;
        listRequests.current.delete(targetScope);
        if (result && (result === "unchanged" || !result.incomplete) && received) {
          cursors.current[targetScope] = { since: new Date(received - 5000).toISOString(),
            fullAt: params.has("since") && cursor ? cursor.fullAt : start };
        }
        if (result === "unchanged") {
          setListErrors(old => old[targetScope] ? { ...old, [targetScope]: false } : old);
          return;
        }
        setListErrors(old => ({ ...old, [targetScope]: !result || result.incomplete }));
        if (!result || result.incomplete) {
          delete cursors.current[targetScope];
          return;
        }
        const raced = generation !== versions.current;
        if (!raced) versions.current[targetScope] = result.version;
        setExtrasReady(result.extrasReady);
        setPartial(value => value === targetScope ? null : value);
        const markers = new Map(seen.current);
        const merge = (items: ConversationListItem[] | null) => reconcileList(items ?? [], result, targetScope, markers, raced);
        if (targetScope === "archivadas") setArchivedItems(merge);
        else setActiveItems(merge);
      });
    },
    [scope, calibrate],
  );

  // ── Hilos ──────────────────────────────────────────────────────────────────

  const fetchThread = useCallback((id: string) => {
    const running = inflight.current.get(id);
    if (running) return running;
    setThreadErrors((current) => current.has(id) ? new Set([...current].filter((key) => key !== id)) : current);
    const start = performance.now();
    const task = fetch(`/api/chats/thread?c=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response): Promise<ConversationDetail | null> => {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("No se pudo cargar el chat.");
        return response.json();
      })
      .then((detail) => {
        if (!detail) {
          recent.delete(id);
          setThreads(current => {
            if (!current[id]) return current;
            const next = { ...current };
            delete next[id];
            return next;
          });
          setMissing((current) => new Set(current).add(id));
          return;
        }
        fetchedAt.current.set(id, performance.now());
        record("thread", performance.now() - start);
        setMissing((current) => current.has(id) ? new Set([...current].filter((key) => key !== id)) : current);
        const marker = seen.current.get(id);
        const fresh = detail.conversation;
        setThreads(current => {
          const prior = current[id]?.detail.conversation;
          const conversation = reconcileRow(prior, fresh, marker);
          return { ...current, [id]: mergeThread(current[id], { ...detail, conversation, window: replyWindow(conversation.last_inbound_at) }) };
        });
        const apply = (items: ConversationListItem[]) => items.map(item => item.id === id
          ? reconcileRow(item, { ...item, ...fresh, lead_name: fresh.lead_name ?? item.lead_name, lead_status: fresh.lead_status ?? item.lead_status }, marker)
          : item);
        setActiveItems(apply);
        setArchivedItems((items) => (items ? apply(items) : items));
      })
      .catch(() => {
        // Conserva el historial ya cargado y permite reintentar si era la primera lectura.
        setThreadErrors((current) => new Set(current).add(id));
      })
      .finally(() => {
        inflight.current.delete(id);
      });
    inflight.current.set(id, task);
    return task;
  }, [record]);

  const prefetch = useCallback(
    (id: string) => {
      const cached = recent.get(id);
      if (!threads[id] && !inflight.current.has(id) && !(owner === cacheKey && cached && Date.now() - cached.at < 15_000)) void fetchThread(id);
    },
    [threads, fetchThread, cacheKey],
  );

  const listed = activeItems.find(item => item.id === selectedId) ?? archivedItems?.find(item => item.id === selectedId);
  const visibleRow = listed ?? thread?.detail.conversation;
  useEffect(() => {
    if (!thread || !visibleRow || !selectedId || readErrors.has(selectedId) || overlayConversation === selectedId) return;
    const { last_inbound_at: marker, unread_count: count } = visibleRow;
    if (!count || !marker) return;
    const message = thread.messages.findLast(m => m.direction === "IN" && Date.parse(m.occurred_at) === Date.parse(marker));
    const bubble = message && document.getElementById("dm-" + message.id);
    if (!bubble) return;
    let visible = false;
    function confirm(id: string, stamp: string) {
      if (document.visibilityState !== "visible" || seen.current.get(id) === stamp) return;
      seen.current.set(id, stamp);
      patchConversation(id, { unread_count: 0 });
      void markConversationRead(id, stamp).then(status => {
        if (seen.current.get(id) !== stamp) return;
        if (status === 204) {
          if (owner === cacheKey) {
            confirmedReads.set(id, stamp);
            if (confirmedReads.size > 500) confirmedReads.delete(confirmedReads.keys().next().value!);
          }
          return;
        }
        seen.current.delete(id);
        const restore = (items: ConversationListItem[]) => items.map(item =>
          item.id === id && item.last_inbound_at === stamp ? { ...item, unread_count: Math.max(item.unread_count, count) } : item);
        setActiveItems(restore);
        setArchivedItems(items => items && restore(items));
        if (status !== 409) setReadErrors(current => new Set(current).add(id));
        void fetchThread(id);
      });
    }
    const check = () => { if (visible) confirm(selectedId, marker); };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      check();
    });
    observer.observe(bubble);
    document.addEventListener("visibilitychange", check);
    return () => {
      observer.disconnect();
      visible = false;
      document.removeEventListener("visibilitychange", check);
    };
  }, [thread, visibleRow, selectedId, readErrors, overlayConversation, cacheKey, patchConversation, fetchThread]);

  const select = useCallback(
    (id: string | null, mode: "push" | "replace" | "none" = "push") => {
      setSelectedId(id);
      setOverlayConversation(null);
      if (mode !== "none") {
        const url = urlFor({ c: id, f: filter, q: search, t: tag });
        if (mode === "push") window.history.pushState(null, "", url);
        else window.history.replaceState(null, "", url);
      }
      if (!id) return;
      // No repetir la lectura que acaba de terminar por hover o foco.
      const fetched = fetchedAt.current.get(id);
      if (fetched === undefined || performance.now() - fetched > 1500) void fetchThread(id);
      const cached = owner === cacheKey && recent.get(id);
      if (cached && Date.now() - cached.at < 60_000) setThreads(current => current[id] ? current : { ...current, [id]: cached.thread });
    },
    [filter, search, tag, cacheKey, fetchThread],
  );

  // Precarga las primeras conversaciones cuando el navegador está libre.
  useEffect(() => {
    const ids = activeItems.slice(0, 3).map((item) => item.id);
    const idle = window.requestIdleCallback ?? ((callback: () => void) => window.setTimeout(callback, 400));
    const handle = idle(() => ids.forEach((id) => prefetch(id)));
    return () => {
      if (window.cancelIdleCallback && typeof handle === "number") window.cancelIdleCallback(handle);
    };
    // Sólo al montar: después precarga el hover.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Atrás / adelante del navegador.
  useEffect(() => {
    function onPopState() {
      const state = readUrl();
      setFilter(state.f);
      setSearch(state.q);
      setTag(state.t);
      setSelectedId(state.c);
      setOverlayConversation(null);
      if (state.c) void fetchThread(state.c);
      if (state.f === "archivadas") reloadList("archivadas");
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [fetchThread, reloadList]);

  // ── Filtros y búsqueda ─────────────────────────────────────────────────────

  function changeFilter(next: ConversationFilter) {
    setFilter(next);
    window.history.replaceState(null, "", urlFor({ c: selectedId, f: next, q: search, t: tag }));
    if (next === "archivadas" && archivedItems === null) reloadList("archivadas");
  }

  function changeTag(next: string | null) {
    setTag(next);
    window.history.replaceState(null, "", urlFor({ c: selectedId, f: filter, q: search, t: next }));
  }

  function changeSearch(value: string) {
    setSearch(value.slice(0, 60));
  }

  // La URL de la búsqueda se escribe cuando se deja de tipear (replaceState no ensucia el historial).
  useEffect(() => {
    if (readUrl().q === deferredSearch) return;
    const location = window.location.href;
    const timer = setTimeout(() => {
      if (window.location.href === location) window.history.replaceState(null, "", urlFor({ c: selectedId, f: filter, q: deferredSearch, t: tag }));
    }, 300);
    return () => clearTimeout(timer);
  }, [deferredSearch, selectedId, filter, tag]);

  const displayed = useMemo(() => Object.keys(pendingTags).length ? scopeItems.map(item => pendingTags[item.id] ? { ...item, tags: pendingTags[item.id] } : item) : scopeItems, [pendingTags, scopeItems]);
  const visible = useMemo(() => filterItems(displayed, { filter, search: deferredSearch, tag }, now),
    [displayed, filter, deferredSearch, tag, now]);

  const counts = useMemo(() => filterCounts(activeItems, now), [activeItems, now]);
  const tags = useMemo(() => filterTags(tagsInUse(scopeItems)), [scopeItems]);

  // ── Realtime ───────────────────────────────────────────────────────────────

  const resyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextPoll = useRef(0);
  const polling = useRef<AbortController | null>(null);
  const refreshInbox = useRef<(full?: boolean) => void>(() => {});
  const forceFull = useRef(false);
  useEffect(() => {
    refreshInbox.current = (full = false) => {
      reloadList("activas", full);
      if (archivedItems !== null) reloadList("archivadas", full);
      if (selectedId) void fetchThread(selectedId);
    };
  }, [reloadList, archivedItems, selectedId, fetchThread]);
  useEffect(() => {
    const requests = listRequests.current;
    return () => {
      if (resyncTimer.current) clearTimeout(resyncTimer.current);
      resyncTimer.current = null;
      polling.current?.abort();
      polling.current = null;
      for (const request of requests.values()) request.abort();
    };
  }, []);

  const scheduleResync = useCallback((full = false) => {
    forceFull.current ||= full;
    if (resyncTimer.current) return;
    resyncTimer.current = setTimeout(() => {
      resyncTimer.current = null;
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      // La base sigue disponible aunque Zernio esté lento. Nunca superponer dos barridos.
      refreshInbox.current(forceFull.current);
      forceFull.current = false;
      if (polling.current || Date.now() < nextPoll.current) return;
      nextPoll.current = Date.now() + 9000;
      const controller = new AbortController();
      polling.current = controller;
      const timeout = setTimeout(() => controller.abort(), 30_000);
      void fetch("/api/chats/sync", {
        method: "POST", headers: { "x-inbox-sync": "1" }, signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error("sync");
        const result: Awaited<ReturnType<typeof pollInboxNow>> = await response.json();
        if (polling.current !== controller) return;
        if (result.retryAfter) nextPoll.current = Date.now() + result.retryAfter * 1000;
        setSync(result);
        if (result.ok) setLastSync(Date.now());
        if (result.imported && document.visibilityState === "visible") refreshInbox.current();
      }).catch(() => {
        if (polling.current === controller) setSync({ ok: false });
      }).finally(() => {
        clearTimeout(timeout);
        if (polling.current === controller) polling.current = null;
      });
    }, 120);
  }, []);

  const connection = useInboxRealtime({
    active: selectedId,
    topic: thread?.detail.wakeTopic,
    diagnostics: metrics.diagnostics,
    signal: metrics.signal,
    messages: thread?.messages,
    reconcile: fetchThread,
    onConversation(row) {
      versions.current = {};
      const id = typeof row.id === "string" ? row.id : null;
      if (!id) return;
      const marker = seen.current.get(id);
      if (marker && typeof row.last_inbound_at === "string" && Date.parse(row.last_inbound_at) <= Date.parse(marker)) row = { ...row, unread_count: 0 };
      const added = (row.status === "ACTIVA" && !activeItems.some(item => item.id === id)) ||
        (row.status === "ARCHIVADA" && archivedItems && !archivedItems.some(item => item.id === id));
      setActiveItems(items => applyConversationChange(items, row, "activas") ?? items);
      setArchivedItems(items => items ? applyConversationChange(items, row, "archivadas") ?? items : items);
      // Evitar otro barrido de miles de filas cuando Realtime trajo el hilo completo.
      if (added && (!row.owner_id || !row.channel_account_id || row.channel !== "INSTAGRAM")) scheduleResync();
      setThreads((current) => {
        const thread = current[id];
        if (!thread) return current;
        if (typeof row.updated_at === "string" && Date.parse(row.updated_at) < Date.parse(thread.detail.conversation.updated_at ?? "")) return current;
        const conversation = { ...thread.detail.conversation };
        for (const key of Object.keys(conversation) as Array<keyof ConversationListItem>) {
          if (key in row && key !== "lead_name" && key !== "lead_status") (conversation as Record<string, unknown>)[key] = row[key];
        }
        return { ...current, [id]: { ...thread, detail: { ...thread.detail, conversation, window: replyWindow(conversation.last_inbound_at) } } };
      });

    },
    onMessage(row, source) {
      const conversationId = typeof row.conversation_id === "string" ? row.conversation_id : null;
      const message = toMessage(row);
      if (!conversationId || !message) return;
      if (conversationId === selectedId && message.direction === "IN") {
        if (thread?.messages.some(m => m.id === message.id)) return;
        metrics.arrival(message.id, source);
        // El INSERT puede adelantarse a la actualización de conversations.
        // Reflejar la vista previa sin inventar no leídos ni confirmar la lectura.
        const updatePreview = (items: ConversationListItem[]) => {
          const item = items.find(entry => entry.id === conversationId);
          if (!item || (item.last_message_at && Date.parse(item.last_message_at) >= Date.parse(message.occurred_at))) return items;
          return applyConversationChange(items, {
            id: conversationId, last_message_at: message.occurred_at,
            last_message_preview: previewOf(message.body, message.attachments),
          }, item.status === "ARCHIVADA" ? "archivadas" : "activas") ?? items;
        };
        setActiveItems(updatePreview);
        setArchivedItems(items => items && updatePreview(items));
      }
      metrics.receipt(message.id, message.delivery_status);
      setThreads((current) => {
        const thread = current[conversationId];
        if (!thread) return current;
        return { ...current, [conversationId]: { ...thread, messages: upsertThreadMessage(thread.messages, message) } };
      });
    },
    onResync: scheduleResync,
  });

  // ── Acciones del hilo ──────────────────────────────────────────────────────

  function pushLocal(conversationId: string, message: ThreadMessage) {
    setThreads((current) => {
      const thread = current[conversationId];
      if (!thread) return current;
      return { ...current, [conversationId]: { ...thread, messages: upsertThreadMessage(thread.messages, message) } };
    });
  }

  function settleLocal(conversationId: string, localId: string, start: number, result: SendResult) {
    metrics.confirm(start, result);
    const sent = result.ok ? result.sent : undefined;
    function confirmedConversation(item: ConversationListItem) {
      if (!sent || item.id !== conversationId || (item.last_message_at && Date.parse(item.last_message_at) > Date.parse(sent.occurred_at))) {
        return item;
      }
      return {
        ...item, last_message_at: sent.occurred_at,
        last_message_preview: previewOf(sent.body, sent.attachments),
      };
    }
    setThreads((current) => {
      const thread = current[conversationId];
      if (!thread) return current;
      let messages = thread.messages;
      if (result.ok) {
        messages = messages.filter((message) => message.id !== localId);
        if (result.sent) messages = upsertThreadMessage(messages, result.sent as ThreadMessage);
        else messages = thread.messages.map((message) => (message.id === localId ? { ...message, local: undefined } : message));
      } else {
        messages = messages.map((message) => (message.id === localId ? { ...message, local: "failed" as const, error: result.message } : message));
      }
      const conversation = confirmedConversation(thread.detail.conversation);
      return { ...current, [conversationId]: { ...thread, messages, detail: { ...thread.detail, conversation } } };
    });
    if (!result.ok) return;
    if (!sent) {
      scheduleResync();
      return;
    }
    const apply = (items: ConversationListItem[]) => sortItems(items.map(confirmedConversation));
    setActiveItems(apply);
  }

  function optimistic(conversationId: string, clientId: string, body: string | null, attachments: ChatMessageView["attachments"]): ThreadMessage {
    return {
      id: `local-${clientId}`,
      direction: "OUT",
      origin: "CRM",
      sent_by: currentUserId,
      body,
      attachments,
      delivery_status: null,
      standby: false,
      edited: false,
      deleted: false,
      occurred_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      local: "sending",
      clientId,
    };
  }

  function sendText(conversationId: string, text: string, clientId = crypto.randomUUID()) {
    const local = optimistic(conversationId, clientId, text, []);
    const start = performance.now();
    pushLocal(conversationId, local);
    void sendChatText({ conversationId, text, clientId }).then(
      (result) => settleLocal(conversationId, local.id, start, result),
      () => settleLocal(conversationId, local.id, start, { ok: false, message: "Se cortó la conexión. Reintentá." }),
    );
  }

  /** Un guardado de las respuestas rápidas: audio, imagen o documento. */
  function sendSaved(conversationId: string, reply: QuickReplyView, clientId = crypto.randomUUID()) {
    const type = reply.kind === "AUDIO" ? "audio" : fileKindOf(reply.mime) === "image" ? "image" : "file";
    const attachments = [type === "audio" ? { type } : { type, filename: reply.fileName ?? reply.title }];
    const local = { ...optimistic(conversationId, clientId, null, attachments), quickReplyId: reply.id } as ThreadMessage & { quickReplyId: string };
    const start = performance.now();
    pushLocal(conversationId, local);
    void sendChatAttachment({ conversationId, quickReplyId: reply.id, clientId }).then(
      (result) => settleLocal(conversationId, local.id, start, result),
      () => settleLocal(conversationId, local.id, start, { ok: false, message: "Se cortó la conexión. Reintentá." }),
    );
  }

  function retry(conversationId: string, message: ThreadMessage) {
    if (!message.clientId) return;
    setThreads((current) => {
      const thread = current[conversationId];
      if (!thread) return current;
      return { ...current, [conversationId]: { ...thread, messages: thread.messages.filter((entry) => entry.id !== message.id) } };
    });
    const quickReplyId = (message as ThreadMessage & { quickReplyId?: string }).quickReplyId;
    const reply = quickReplyId ? quickReplies.find((entry) => entry.id === quickReplyId) : undefined;
    if (reply) sendSaved(conversationId, reply, message.clientId);
    else if (message.body) sendText(conversationId, message.body, message.clientId);
  }

  function loadOlder(conversationId: string) {
    const thread = threads[conversationId];
    const oldest = thread?.messages.find((message) => !message.local);
    if (!thread || !oldest || thread.loadingOlder) return;
    setThreads((current) => ({ ...current, [conversationId]: { ...current[conversationId], loadingOlder: true } }));
    void loadOlderMessages(conversationId, oldest.occurred_at).then((result) => {
      setThreads((current) => {
        const existing = current[conversationId];
        if (!existing) return current;
        const ids = new Set(existing.messages.map((message) => message.id));
        const older = (result.messages as ThreadMessage[]).filter((message) => !ids.has(message.id));
        return { ...current, [conversationId]: { ...existing, messages: [...older, ...existing.messages], hasOlder: result.hasOlder, loadingOlder: false } };
      });
    });
  }

  const archive = useCallback(
    (conversationId: string) => {
      const thread = threads[conversationId];
      const item = activeItems.find((entry) => entry.id === conversationId) ?? archivedItems?.find((entry) => entry.id === conversationId) ?? thread?.detail.conversation;
      if (!item) return;
      const toArchived = item.status !== "ARCHIVADA";
      const status = toArchived ? "ARCHIVADA" : "ACTIVA";

      // El siguiente de la lista, para seguir trabajando sin volver a elegir.
      const index = visible.findIndex((entry) => entry.id === conversationId);
      const next = visible[index + 1] ?? visible[index - 1] ?? null;

      updateItems(toArchived ? "activas" : "archivadas", (items) => items.filter((entry) => entry.id !== conversationId));
      updateItems(toArchived ? "archivadas" : "activas", (items) => sortItems([{ ...item, status }, ...items.filter((entry) => entry.id !== conversationId)]));
      patchConversation(conversationId, { status });
      if (selectedId === conversationId && ((toArchived && scope === "activas") || (!toArchived && scope === "archivadas"))) select(next?.id ?? null, "replace");

      void setConversationArchived(conversationId, toArchived).then((result) => {
        if (result.ok) return;
        // No se pudo: vuelve a donde estaba.
        updateItems(toArchived ? "archivadas" : "activas", (items) => items.filter((entry) => entry.id !== conversationId));
        updateItems(toArchived ? "activas" : "archivadas", (items) => sortItems([item, ...items]));
        patchConversation(conversationId, { status: item.status });
      });
    },
    [threads, activeItems, archivedItems, visible, updateItems, patchConversation, selectedId, scope, select],
  );

  // ── Teclado ────────────────────────────────────────────────────────────────

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (document.querySelector("[role=dialog]")) return;

      const index = visible.findIndex((item) => item.id === selectedId);
      switch (event.key) {
        case "j":
        case "ArrowDown": {
          const next = visible[Math.min(visible.length - 1, index + 1)] ?? visible[0];
          if (next) {
            event.preventDefault();
            select(next.id, "replace");
            document.querySelector(`[data-conversation-id="${next.id}"]`)?.scrollIntoView({ block: "nearest" });
          }
          break;
        }
        case "k":
        case "ArrowUp": {
          const previous = visible[Math.max(0, index - 1)];
          if (previous) {
            event.preventDefault();
            select(previous.id, "replace");
            document.querySelector(`[data-conversation-id="${previous.id}"]`)?.scrollIntoView({ block: "nearest" });
          }
          break;
        }
        case "/":
          event.preventDefault();
          searchRef.current?.focus();
          break;
        case "e":
          if (selectedId) {
            event.preventDefault();
            archive(selectedId);
          }
          break;
        case "r":
          if (selectedId) {
            event.preventDefault();
            document.getElementById("chat-composer-input")?.focus();
          }
          break;
        case "Escape":
          if (selectedId && window.matchMedia("(max-width: 1023px)").matches) select(null);
          break;
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, selectedId, select, archive]);

  // ── Respuestas rápidas ─────────────────────────────────────────────────────

  useEffect(() => {
    if (!selectedId || quickReady) return;
    const controller = new AbortController();
    void fetch("/api/chats/sync?extras=1", { signal: controller.signal, cache: "no-store" })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (!data || controller.signal.aborted) return;
        previewsSignedAt.current = Date.now();
        setQuickReplies(data.replies.items);
        setQuickReady(data.replies.ready);
        setAutomations(data.automations);
      }).catch(() => {});
    return () => controller.abort();
  }, [selectedId, quickReady]);

  const refreshPreviews = useCallback(() => {
    if (refreshingPreviews.current || Date.now() - previewsSignedAt.current < PREVIEW_REFRESH_MS) return;
    refreshingPreviews.current = true;
    void listQuickReplies()
      .then((result) => {
        if (!result.ready) return;
        previewsSignedAt.current = Date.now();
        // Sólo las URLs: si mientras tanto se agregó o borró algo acá, eso se respeta.
        const fresh = new Map(result.items.map((item) => [item.id, item.previewUrl]));
        setQuickReplies((items) => items.map((item) => (fresh.has(item.id) ? { ...item, previewUrl: fresh.get(item.id) ?? null } : item)));
      })
      .catch(() => {
        // Sin red: se reintenta la próxima vez que se abra el panel.
      })
      .finally(() => {
        refreshingPreviews.current = false;
      });
  }, []);

  const composerQuickReplies: ComposerQuickReplies = {
    ready: quickReady,
    items: quickReplies,
    onSendAttachment: (reply) => {
      if (selectedId) sendSaved(selectedId, reply);
    },
    onSaveText: async (title, body) => {
      const result = await createTextQuickReply({ title, body });
      if (result.ok && result.item) setQuickReplies((items) => [...items, result.item!]);
      return result;
    },
    onUpdate: async (id, input) => {
      const result = await renameQuickReply(id, input);
      if (result.ok) setQuickReplies((items) => items.map((item) => (item.id === id ? { ...item, title: input.title, body: input.body !== undefined && item.kind === "TEXTO" ? input.body : item.body } : item)));
      return result;
    },
    onDelete: async (id) => {
      const result = await deleteQuickReply(id);
      if (result.ok) setQuickReplies((items) => items.filter((item) => item.id !== id));
      return result;
    },
    onRecord: () => setRecorderOpen(true),
    onUploadFile: async (file, title) => {
      const result = await uploadFileQuickReply(file, title);
      if (result.ok && result.item) setQuickReplies((items) => [...items, result.item!]);
      return result;
    },
    onUsed: (reply) => {
      setQuickReplies((items) => items.map((item) => (item.id === reply.id ? { ...item, useCount: item.useCount + 1 } : item)));
      if (reply.kind === "TEXTO") void markQuickReplyUsed(reply.id);
    },
    onOpen: refreshPreviews,
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  const selectedItem = selectedId ? (thread?.detail.conversation ?? activeItems.find((item) => item.id === selectedId) ?? archivedItems?.find((item) => item.id === selectedId)) : undefined;
  const panelConversation = thread && {
    ...thread.detail.conversation,
    ...(listed && { tags: listed.tags, follow_up_at: listed.follow_up_at, follow_up_note: listed.follow_up_note,
      source_automation_id: listed.source_automation_id, lead_id: listed.lead_id, lead_name: listed.lead_name, lead_status: listed.lead_status }),
    ...(selectedId && pendingTags[selectedId] ? { tags: pendingTags[selectedId] } : {}),
  };
  const showPanel = Boolean(thread && panelOpen);

  const emptyHint = search
    ? "Ninguna conversación coincide con la búsqueda."
    : tag
      ? "Ninguna conversación tiene esa etiqueta acá."
      : filter === "sin_leer"
        ? "No tenés mensajes sin leer."
        : filter === "por_responder"
          ? "No hay nadie esperando tu respuesta. 👌"
          : filter === "ventana"
            ? "Ninguna ventana de 24 h está por cerrarse."
            : filter === "seguimiento"
              ? "No tenés seguimientos para hoy."
              : filter === "archivadas"
                ? archivedItems === null
                  ? "Cargando…"
                  : "No hay conversaciones archivadas."
                : "Todavía no hay conversaciones.";

  const contact = thread && panelConversation && panelOpen ? (
    <ContactPanel
      key={panelConversation.id}
      onPendingTags={tags => setPendingTags(current => {
        const next = { ...current };
        if (tags) next[panelConversation.id] = tags;
        else delete next[panelConversation.id];
        return next;
      })}
      conversation={panelConversation}
      lead={thread.detail.lead}
      canLink={thread.detail.account.isOwner}
      labels={labels}
      allTags={tags.map((entry) => entry.tag)}
      automation={panelConversation.source_automation_id ? (automationById.get(panelConversation.source_automation_id) ?? null) : null}
      extrasReady={extrasReady && thread.detail.extrasReady}
      onPatch={(patch) => patchConversation(panelConversation.id, patch)}
      onLeadChanged={() => {
        void fetchThread(panelConversation.id);
        reloadList("activas");
      }}
      onClose={wideInbox ? togglePanel : undefined}
    />
  ) : null;

  return (
    <div ref={inboxRef} className={cn("grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] lg:grid-cols-[340px_minmax(0,1fr)]", selectedId && "lm-chat-active", showPanel && "xl:grid-cols-[340px_minmax(0,1fr)_300px]")}>
      {metrics.dialog(connection, lastSync)}
      <aside className={cn("min-h-0 min-w-0 lg:border-r lg:border-lm-line", selectedId ? "hidden lg:block" : "")}>
        <ConversationList
          items={visible}
          connection={metrics.trigger(connection)}
          health={sync?.health}
          syncError={sync?.ok === false}
          listError={Boolean(listErrors[scope])}
          selectedId={selectedId}
          onSelect={select}
          onPrefetch={prefetch}
          filter={filter}
          onFilterChange={changeFilter}
          counts={counts}
          search={search}
          onSearchChange={changeSearch}
          searchRef={searchRef}
          tags={tags}
          tag={tag}
          onTagChange={changeTag}
          labels={labels}
          partial={partial === scope}
          loading={partial === scope || listLoading && (filter === "archivadas" || Boolean(search))}
          emptyHint={partial === scope ? "Cargando conversaciones…" : emptyHint}
          now={now}
        />
      </aside>

      <section className={cn("min-h-0 min-w-0 max-lg:overflow-clip", selectedId ? "" : "hidden lg:block")}>
        {thread ? (
          <div key={thread.detail.conversation.id} className="lm-chat-thread relative h-full min-h-0">
            {selectedId && readErrors.has(selectedId) && <button type="button" className="absolute top-14 left-3 z-10 rounded-lg bg-lm-raised px-3 py-2 text-sm shadow" onClick={() => setReadErrors(current => new Set([...current].filter(id => id !== selectedId)))}>
              No se pudo guardar el visto. Reintentar
            </button>}
            <ChatThread
              thread={thread}
              connection={metrics.trigger(connection, true)}
              onSend={(text) => sendText(thread.detail.conversation.id, text)}
              onRetry={(message) => retry(thread.detail.conversation.id, message)}
              onLoadOlder={() => loadOlder(thread.detail.conversation.id)}
              onArchive={() => archive(thread.detail.conversation.id)}
              onBack={() => select(null, "replace")}
              onTogglePanel={togglePanel}
              panelOpen={panelOpen}
              quickReplies={composerQuickReplies}
              now={now}
              onAssistantReview={(review) => patchConversation(thread.detail.conversation.id, { assistant: review })}
            />
          </div>
        ) : selectedId && threadErrors.has(selectedId) ? (
          <div className="grid h-full place-items-center px-6 text-center">
            <div className="flex flex-col items-center gap-3">
              <p role="alert" className="text-sm text-lm-ink-2">No se pudo cargar la conversación.</p>
              <Button onClick={() => void fetchThread(selectedId)}>Reintentar</Button>
              <MobileBack onBack={() => select(null, "replace")} />
            </div>
          </div>
        ) : selectedId && !missing.has(selectedId) ? (
          <ThreadSkeleton item={selectedItem} onBack={() => select(null, "replace")} />
        ) : (
          <div className="grid h-full place-items-center px-6 text-center">
            <div className="flex max-w-xs flex-col items-center gap-2">
              <MessageSquare className="size-6 text-lm-ink-3" strokeWidth={1.5} />
              <p className="font-lm-sans text-[13.5px] text-lm-ink-2">{selectedId ? "No se encontró esa conversación." : "Elegí una conversación para leerla y responder."}</p>
              <p className="hidden text-xs text-lm-ink-3 lg:block">J y K para moverte · / para buscar · E para archivar</p>
              {selectedId ? <MobileBack onBack={() => select(null, "replace")} /> : null}
            </div>
          </div>
        )}
      </section>

      {contact ? wideInbox ? (
        <aside className="min-h-0 min-w-0 border-l border-lm-line">{contact}</aside>
      ) : (
        <Dialog open sheet onClose={togglePanel} title="Contacto" className="h-[min(86dvh,44rem)] [&>div:last-child]:flex-1">
          {contact}
        </Dialog>
      ) : null}

      <AudioRecorderDialog open={recorderOpen} onClose={() => setRecorderOpen(false)} onSaved={(item) => setQuickReplies((items) => [...items, item])} />
    </div>
  );
}

/** Mientras llega un hilo que no estaba en memoria: la forma real de la pantalla, con lo que ya se sabe. */
function MobileBack({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} aria-label="Volver a los chats" className="grid size-11 shrink-0 place-items-center rounded-full active:bg-lm-ink/10 lg:hidden">
      <ArrowLeft className="size-5" aria-hidden />
    </button>
  );
}

function ThreadSkeleton({ item, onBack }: { item?: ConversationListItem; onBack: () => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col" role="status" aria-label="Cargando la conversación">
      <div className="flex items-center gap-3 border-b border-lm-line px-4 py-3">
        <MobileBack onBack={onBack} />
        <div className="size-10 shrink-0 rounded-full bg-lm-raised" />
        <div className="flex flex-col gap-1.5">
          {item ? <span className="font-lm-sans text-[15px] font-semibold text-lm-ink">{item.participant_name || (item.participant_handle ? `@${item.participant_handle}` : "")}</span> : <div className="lm-smoke w-40" />}
          <div className="lm-smoke w-28" />
        </div>
      </div>
      <div className="flex flex-1 flex-col justify-end gap-3 px-4 py-4">
        {[60, 38, 72, 45].map((width, index) => (
          <div key={index} className={cn("flex", index % 2 ? "justify-end" : "justify-start")}>
            <div className="h-9 rounded-lm-md bg-lm-raised" style={{ width: `${width}%` }} />
          </div>
        ))}
      </div>
      <div className="h-[74px] border-t border-lm-line" />
    </div>
  );
}
