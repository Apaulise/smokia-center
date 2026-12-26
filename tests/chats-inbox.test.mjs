import assert from "node:assert/strict";
import { test } from "node:test";

import { reconcileList, reconcileRow } from "../lib/chats/reconcile.ts";
import { appendSample, calibrateClock, incomingTimes, pollDelay, summarize } from "../lib/chats/latency.ts";
import { attentionTags, suggestedFollowUpAt } from "../lib/chats/attention.ts";
import { CHAT_PILOT_HUB_PATH, chatPilotAccess, evaluatePilotChat, pilotAutoReplyDecision, pilotContextGap, pilotInvitationAcknowledged, pilotMeetingOpportunity, pilotRevision, pilotTrialCanReview, pilotUnattendedInbound, resolvePilotContext } from "../lib/chats/pilot.ts";
import { pilotTrainingCriteria } from "../lib/chats/pilot-training.ts";
import { hostedPilotConfig, matchesNewChatCutoff } from "../lib/chats/pilot-hosted.ts";
import { isZernioAutomationReply } from "../lib/chats/zernio.ts";
import { buildPilotHistoryExamples, selectPilotHistoryExamples, summarizePilotReplyStyle } from "../lib/chats/pilot-history.ts";

test("el alcance de producción conserva el piloto anterior y exige un corte para chats nuevos", () => {
  const previous = { mode: "auto", token: "a".repeat(32), accountId: "068bf852-5238-41b3-bc0f-075f93513342",
    chatId: "068bf852-5238-41b3-bc0f-075f93513343", autoFrom: "2026-12-06T03:00:00Z" };
  assert.equal(hostedPilotConfig.parse(previous).scope, "single");
  assert.equal(hostedPilotConfig.safeParse({ ...previous, scope: "new_chats" }).success, false);
  assert.equal(hostedPilotConfig.parse({ ...previous, scope: "new_chats", newChatsFrom: previous.autoFrom }).scope, "new_chats");
});

test("el corte excluye hilos previos aunque reciban otro DM o se importen después", () => {
  const cutoff = "2026-12-06T03:00:00Z";
  const before = "2026-12-06T02:59:59Z";
  const after = "2026-12-06T03:01:00Z";
  assert.equal(matchesNewChatCutoff(cutoff, after, after), true);
  assert.equal(matchesNewChatCutoff(cutoff, before, after), false);
  assert.equal(matchesNewChatCutoff(cutoff, after, before), false);
  assert.equal(matchesNewChatCutoff(cutoff, after, undefined), false);
});
import {
  applyConversationChange,
  awaitingReply,
  fillQuickReply,
  filterCounts,
  filterItems,
  sortItems,
  upsertThreadMessage,
} from "../lib/chats/inbox.ts";
import { audioMimeOf, fileKindOf, fileMimeOf, fileSizeLimit, formatDuration, formatFileSize, matchQuickReplies, sendableNoun } from "../lib/chats/quick-replies.ts";
import { describeTag, filterTags, labelMap, normalizeTag, orderTags, PRESET_TAGS, stageOf } from "../lib/chats/tag-view.ts";
import { downmix, encodeWav, resample } from "../lib/chats/wav.ts";

const NOW = Date.parse("2026-11-14T18:00:00Z");
test("la medición separa persistencia y pantalla, sin historial ni relojes inválidos", () => {
  assert.deepEqual(incomingTimes(1000, 1600, 1700, 800), { storage: 600, render: 100, incoming: 700 });
  assert.equal(incomingTimes(1000, 1600, 1700, 1200), null);
  assert.equal(incomingTimes(1000, 1600, 1500, 800), null);
  assert.equal(incomingTimes(1000, NaN, 1500, 800), null);
});

test("el reloj del navegador se ajusta al servidor sin sumar el tiempo de consulta", () => {
  const sample = calibrateClock(null, 5000, 6100, 2550, 3550);
  assert.deepEqual(sample, { offset: -2500, transit: 100 });
  assert.equal(calibrateClock(sample, 5000, 6200, 2600, 3600), sample);
  assert.equal(calibrateClock(sample, 5000, 6200, 0, 0), sample);
  assert.equal(calibrateClock(null, 5000, 9500, 2550, 3550), null);
});

test("respaldo adaptativo y métricas acotadas por sesión", () => {
  assert.deepEqual(["live", "connecting", "recovering", "offline"].map(pollDelay), [20000, 10000, 10000, null]);
  let samples = {};
  for (let i = 0; i <= 100; i++) samples = appendSample(samples, "send", i);
  assert.equal(samples.send.length, 100);
  assert.equal(appendSample(samples, "send", -1), samples);
  assert.deepEqual(summarize(samples.send), { last: 100, median: 50, p95: 95 });
  assert.equal(summarize([]), null);
});

test("un eco antiguo no pisa una lectura más reciente", () => {
  const sent = { id: "id", updated_at: "2026-12-19T19:00:00Z", delivery_status: "sent" };
  const read = { ...sent, updated_at: "2026-12-19T19:00:05Z", delivery_status: "read" };
  assert.deepEqual(upsertThreadMessage([read], sent), [read]);
});

const hoursAgo = (h) => new Date(NOW - h * 3_600_000).toISOString();

test("solo un DM anterior de una automatización de Zernio habilita el siguiente mensaje", () => {
  const evidence = { direction: "outgoing", sentVia: "workflow", sentAt: hoursAgo(2), deliveryStatus: "sent" };
  const isEligible = (patch = {}) => isZernioAutomationReply({ ...evidence, ...patch }, hoursAgo(24), hoursAgo(1));
  assert.equal(isEligible(), true);
  assert.equal(isEligible({ sentVia: "comment_automation" }), true);
  assert.equal(isEligible({ sentVia: "sequence" }), true);
  assert.equal(isEligible({ sentVia: "broadcast" }), false);
  assert.equal(isEligible({ sentVia: "api" }), false);
  assert.equal(isEligible({ sentVia: "human" }), false);
  assert.equal(isEligible({ sentVia: null }), false);
  assert.equal(isEligible({ direction: "incoming" }), false);
  assert.equal(isEligible({ deliveryStatus: "failed" }), false);
  assert.equal(isEligible({ isDeleted: true }), false);
  assert.equal(isEligible({ sentAt: hoursAgo(25) }), false);
  assert.equal(isEligible({ sentAt: hoursAgo(0.9) }), false);
});

test("el envío automático queda acotado a un chat y deriva la coordinación al equipo", () => {
  const inbound = { direction: "IN", body: "Quiero automatizar las consultas de mi negocio.", occurred_at: hoursAgo(1), attachmentTypes: [] };
  const review = { decision: "reply", tags: ["negocio"], draft: "¿Qué tipo de consultas reciben más seguido?" };
  const turn = { inbound, alreadyAnswered: false };
  assert.equal(pilotAutoReplyDecision(review, turn, NOW), "send");
  assert.equal(pilotAutoReplyDecision({ ...review, tags: ["negocio", "agenda"] }, turn, NOW), "handoff");
  assert.equal(pilotAutoReplyDecision(review, { ...turn, alreadyAnswered: true }, NOW), "skipped");
  assert.equal(pilotAutoReplyDecision(review, { ...turn, inbound: { ...inbound, occurred_at: hoursAgo(25) } }, NOW), "skipped");
  assert.equal(pilotAutoReplyDecision({ ...review, draft: "Ya te agendé para mañana." }, turn, NOW), "handoff");
  assert.equal(pilotAutoReplyDecision({ ...review, draft: "Mirá https://example.test" }, turn, NOW), "handoff");
  assert.equal(pilotAutoReplyDecision(review, { ...turn, inbound: { ...inbound, body: "Por favor no me escriban más." } }, NOW), "skipped");
});

test("recibir una invitación conserva la agenda sin pedir intervención otra vez", () => {
  const inbound = { direction: "IN", body: "Perfecto me llegó gracias", occurred_at: hoursAgo(1), attachmentTypes: [] };
  assert.equal(pilotInvitationAcknowledged(inbound.body, "Listo, te mandé la invitación para el viernes."), true);
  assert.equal(pilotInvitationAcknowledged("Perfecto, ¿me llegó al mail correcto?", "Te mandé la invitación"), false);
  assert.equal(pilotInvitationAcknowledged(inbound.body, "Te mandé la guía de automatización"), false);
  assert.equal(pilotAutoReplyDecision({ decision: "wait", tags: ["negocio", "agenda"], draft: "" }, { inbound, alreadyAnswered: false }, NOW), "skipped");
});

function item(overrides = {}) {
  return {
    id: "c1",
    owner_id: "o",
    channel_account_id: "a",
    channel: "INSTAGRAM",
    participant_handle: "ana.perez",
    participant_name: "Ana Pérez",
    participant_picture: null,
    participant_external_id: "123",
    lead_id: null,
    status: "ACTIVA",
    last_message_at: hoursAgo(1),
    last_message_preview: "hola",
    last_inbound_at: hoursAgo(1),
    unread_count: 0,
    thread_owner: null,
    participant_profile: null,
    zernio_contact_id: null,
    tags: [],
    follow_up_at: null,
    follow_up_note: null,
    source_automation_id: null,
    lead_name: null,
    lead_status: null,
    ...overrides,
  };
}

test("le toca responder a uno si el último mensaje es de la persona", () => {
  assert.equal(awaitingReply(item()), true);
  assert.equal(awaitingReply(item({ last_inbound_at: hoursAgo(3) })), false);
  assert.equal(awaitingReply(item({ last_inbound_at: null })), false);
});

test("el recordatorio del asistente deja margen frente a la ventana de Instagram", () => {
  assert.equal(suggestedFollowUpAt(hoursAgo(16), hoursAgo(18)), hoursAgo(4));
  assert.equal(suggestedFollowUpAt(hoursAgo(2), hoursAgo(18)), hoursAgo(-4));
  assert.equal(suggestedFollowUpAt(hoursAgo(1), hoursAgo(24)), null);
  assert.equal(suggestedFollowUpAt("error", hoursAgo(24)), null);
});

test("el piloto separa las señales de Zernio y deja una sola intención vigente", () => {
  const conversation = item({ tags: ["negocio", "Curiosos", "seguimiento", "kw-claude"] });
  const baseline = evaluatePilotChat(conversation, null, undefined, NOW);
  assert.deepEqual(baseline.tags, []);
  assert.equal(baseline.action, "review");

  const review = { revision: pilotRevision(conversation), tags: ["negocio"], decision: "reply", reason: "Describió una necesidad", draft: "¿Cómo lo hacen hoy?" };
  assert.deepEqual(evaluatePilotChat(conversation, review, undefined, NOW).tags, ["negocio"]);
  assert.deepEqual(evaluatePilotChat(conversation, review, "curioso", NOW).tags, ["curioso"]);
  assert.deepEqual(evaluatePilotChat({ ...conversation, last_message_at: hoursAgo(0) }, review, undefined, NOW).tags, []);
});

test("una entrada nueva resuelve el seguimiento de Zernio y vuelve a poner el chat por responder", () => {
  const waiting = item({ tags: ["negocio", "seguimiento"], last_message_at: hoursAgo(14), last_inbound_at: hoursAgo(15) });
  assert.equal(evaluatePilotChat(waiting, null, undefined, NOW).action, "follow_up");
  assert.deepEqual(evaluatePilotChat(waiting, null, undefined, NOW).tags, ["negocio", "seguimiento"]);
  const replied = { ...waiting, last_message_at: hoursAgo(0), last_inbound_at: hoursAgo(0) };
  assert.equal(evaluatePilotChat(replied, null, undefined, NOW).action, "handoff");
  assert.deepEqual(evaluatePilotChat(replied, null, undefined, NOW).tags, ["negocio"]);
  const decision = { revision: pilotRevision(waiting), tags: ["negocio"], decision: "wait", reason: "Ya acordaron el próximo paso", draft: "" };
  assert.equal(evaluatePilotChat(waiting, decision, undefined, NOW).followUpAt, null);
});

test("la instancia del piloto permite leer la bandeja y rechaza rutas de escritura", () => {
  assert.equal(chatPilotAccess("/leads/chats", "GET"), true);
  assert.equal(chatPilotAccess("/api/chats/pilot/review", "POST"), true);
  assert.equal(chatPilotAccess("/login", "POST"), false);
  assert.equal(chatPilotAccess("/leads/chats", "POST"), false);
  assert.equal(chatPilotAccess("/api/jobs/chats-sync", "GET"), false);
  assert.equal(chatPilotAccess("/api/zernio/webhook", "POST"), false);
  assert.equal(chatPilotAccess(CHAT_PILOT_HUB_PATH, "GET"), true);
  assert.equal(chatPilotAccess(CHAT_PILOT_HUB_PATH, "POST"), true);
  assert.equal(chatPilotAccess(CHAT_PILOT_HUB_PATH, "DELETE"), false);
});

test("aceptar un recurso después de una plantilla sin texto requiere recuperar el contexto", () => {
  const messages = [
    { direction: "OUT", body: null, attachmentTypes: ["template"] },
    { direction: "IN", body: "¡Dale! Pasalo", attachmentTypes: [] },
  ];
  assert.equal(pilotContextGap(messages, false), true);
  assert.equal(pilotContextGap(messages, true), false);
  const chat = item({ tags: ["negocio"] });
  const decision = { revision: pilotRevision(chat), tags: [], decision: "review", reason: "Falta identificar el recurso", draft: "¿Cuál querías?" };
  assert.equal(evaluatePilotChat(chat, decision, undefined, NOW).action, "review");
  assert.equal(evaluatePilotChat(chat, { ...decision, decision: "reply" }, undefined, NOW).action, "reply");
  const modelWait = { ...decision, decision: "wait", draft: "" };
  assert.equal(resolvePilotContext(modelWait, true).decision, "review");
  assert.match(resolvePilotContext(modelWait, true).draft, /recurso/);
  assert.equal(resolvePilotContext(modelWait, false).decision, "wait");
});

test("el piloto de reunión exige evidencia textual del último DM y descarta reels sin texto", () => {
  const human = { direction: "IN", body: "¿Podemos coordinar una llamada para ver la automatización?", attachmentTypes: [], occurred_at: hoursAgo(1) };
  const shared = { ...human, body: null, attachmentTypes: ["video"] };
  const proposed = { decision: "reply", tags: ["negocio", "agenda"], draft: "¿Qué día te sirve?", reason: "Pide una llamada", meetingEvidence: "coordinar una llamada" };
  assert.equal(pilotMeetingOpportunity(proposed, human), "coordinar una llamada");
  assert.equal(pilotMeetingOpportunity(proposed, shared), null);
  assert.equal(pilotMeetingOpportunity({ ...proposed, meetingEvidence: "evidencia inventada" }, { ...human, body: "¿Cuánto sale el servicio?" }), null);
  assert.equal(pilotMeetingOpportunity({ ...proposed, decision: "close" }, human), null);
  assert.equal(pilotMeetingOpportunity({ ...proposed, meetingEvidence: null }, human), "Podemos coordinar una llamada");
  assert.equal(pilotMeetingOpportunity({ ...proposed, meetingEvidence: null }, { ...human, body: "No podemos coordinar una llamada ahora." }), null);

  const chat = item();
  assert.equal(pilotTrialCanReview(chat, human, NOW), true);
  assert.equal(pilotTrialCanReview(chat, { ...human, direction: "OUT" }, NOW), false);
  assert.equal(pilotTrialCanReview(chat, human, NOW + 24 * 3_600_000), false);
});

test("un envío de Zernio conserva el DM por calificar y una respuesta humana lo retira", () => {
  const prior = { direction: "OUT", origin: "AUTOMATIZACION", occurred_at: hoursAgo(2), body: "¿Te va una llamada de 20 minutos?" };
  const inbound = { direction: "IN", origin: "CLIENTE", occurred_at: hoursAgo(1), body: "Sí, dale" };
  const auto = { direction: "OUT", origin: "AUTOMATIZACION", occurred_at: hoursAgo(0), body: "Te paso los próximos pasos" };
  const chat = item({ last_message_at: auto.occurred_at, last_inbound_at: inbound.occurred_at });
  const turn = pilotUnattendedInbound(chat, [prior, inbound, auto], NOW);
  assert.equal(turn?.inbound, inbound);
  assert.equal(turn?.alreadyAnswered, true);
  assert.equal(pilotUnattendedInbound(chat, [prior, inbound, { ...auto, origin: "CRM" }], NOW), null);

  const waited = { decision: "wait", tags: ["agenda"], meetingEvidence: "" };
  assert.equal(pilotMeetingOpportunity(waited, inbound, turn), "Sí, dale");
  assert.equal(pilotMeetingOpportunity(waited, inbound, { ...turn, previousOutbound: null }), null);
  const business = { ...inbound, body: "Quiero automatizar las respuestas de mis clientes" };
  assert.equal(pilotMeetingOpportunity({ ...waited, tags: ["negocio"], meetingEvidence: business.body }, business, turn), null);
});

test("el entrenamiento sólo recupera criterios explícitos de otros casos y prioriza el mismo contexto", () => {
  const feedback = (chatId, savedAt, contextGap, signals, criterion) => ({ chatId, savedAt, contextGap, signals, criterion });
  const cases = [
    feedback("current", hoursAgo(0), true, ["negocio"], "Excluir el propio caso"),
    feedback("1", hoursAgo(1), false, ["negocio"], "Criterio comercial"),
    feedback("2", hoursAgo(2), true, [], "Confirmar el recurso si se perdió la plantilla"),
    feedback("3", hoursAgo(3), true, [], ""),
    feedback("4", hoursAgo(4), true, [], "Confirmar el recurso si se perdió la plantilla"),
  ];
  assert.deepEqual(pilotTrainingCriteria(cases, "current", [], true), ["Confirmar el recurso si se perdió la plantilla"]);
});

test("los ejemplos históricos requieren una respuesta atribuida y una consulta previa", () => {
  const thread = { id: "a", participant_name: "María Pérez", participant_handle: "maria_turnos", tags: ["negocio"] };
  const messages = [
    { id: "in", conversation_id: "a", direction: "IN", origin: "CLIENTE", sent_by: null, occurred_at: hoursAgo(5), body: "Necesito automatizar los turnos y recordatorios." },
    { id: "bot", conversation_id: "a", direction: "OUT", origin: "AUTOMATIZACION", sent_by: null, occurred_at: hoursAgo(4), body: "Plantilla de prueba" },
    { id: "manual", conversation_id: "a", direction: "OUT", origin: "CRM", sent_by: "operator", occurred_at: hoursAgo(3), body: "Hola María, ¿cómo registran los turnos hoy? Mi correo es equipo@example.test." },
    { id: "unattributed", conversation_id: "a", direction: "OUT", origin: "APP", sent_by: null, occurred_at: hoursAgo(2), body: "Origen sin confirmar" },
  ];
  const samples = buildPilotHistoryExamples([thread], messages);
  assert.deepEqual(summarizePilotReplyStyle(messages), {
    sampleSize: 1, typicalWordCount: 11, percentWithQuestion: 100,
  });
  assert.equal(samples.length, 1);
  assert.match(samples[0].reply, /cómo registran los turnos hoy/);
  assert.doesNotMatch(samples[0].reply, /María|equipo@example|Plantilla/);
  assert.equal(selectPilotHistoryExamples(samples, "a", ["negocio"], "Hay que automatizar turnos y recordatorios").length, 0);
  assert.equal(selectPilotHistoryExamples(samples, "b", ["negocio"], "Estamos buscando automatizar los recordatorios de turnos").length, 1);
  assert.equal(selectPilotHistoryExamples(samples, "b", ["negocio"], "Quiero el recurso de Excel").length, 0);
});

test("un nuevo mensaje invalida el seguimiento y las etiquetas del análisis anterior", () => {
  const reviewed = item({
    tags: ["Curiosos", "negocio", "tofu"],
    assistant: { source_at: hoursAgo(1), decision: "follow_up", tags: ["negocio", "agenda", "seguimiento"], follow_up_at: hoursAgo(0) },
  });
  const newer = { ...reviewed, last_message_at: hoursAgo(0), last_inbound_at: hoursAgo(0) };
  assert.deepEqual(attentionTags(reviewed), ["curioso", "negocio", "tofu", "agenda", "seguimiento"]);
  assert.deepEqual(attentionTags(newer), ["curioso", "negocio", "tofu"]);
  assert.equal(filterCounts([reviewed], NOW).seguimiento, 1);
  assert.equal(filterCounts([newer], NOW).seguimiento, 0);
  assert.equal(filterCounts([newer], NOW).por_responder, 1);
});

test("filtros de cliente: por responder, ventana por cerrar, seguimiento, etiqueta y búsqueda sin tildes", () => {
  const items = [
    item({ id: "a" }),
    item({ id: "b", last_inbound_at: hoursAgo(20), last_message_at: hoursAgo(20) }),
    item({ id: "c", last_inbound_at: hoursAgo(30), last_message_at: hoursAgo(2), tags: ["tofu"], follow_up_at: hoursAgo(1) }),
  ];
  const view = (filter, extra = {}) => filterItems(items, { filter, search: "", tag: null, ...extra }, NOW).map((x) => x.id);
  assert.deepEqual(view("por_responder"), ["a", "b"]);
  assert.deepEqual(view("ventana"), ["b"]);
  assert.deepEqual(view("seguimiento"), ["c"]);
  assert.deepEqual(view("todas", { tag: "tofu" }), ["c"]);
  assert.deepEqual(view("todas", { search: "perez" }), ["a", "b", "c"]);
  assert.deepEqual(filterCounts(items, NOW), { sin_leer: 0, por_responder: 2, ventana: 1, seguimiento: 1 });
});

test("Realtime: actualiza y reordena, saca lo archivado y pide recargar si la conversación es nueva", () => {
  const items = sortItems([item({ id: "a", last_message_at: hoursAgo(5) }), item({ id: "b", last_message_at: hoursAgo(2) })]);
  const moved = applyConversationChange(items, { id: "a", last_message_at: hoursAgo(0), unread_count: 2, tags: ["mofu"] }, "activas");
  assert.deepEqual(moved.map((x) => x.id), ["a", "b"]);
  assert.equal(moved[0].unread_count, 2);
  assert.deepEqual(moved[0].tags, ["mofu"]);
  assert.deepEqual(applyConversationChange(items, { id: "a", status: "ARCHIVADA" }, "activas").map((x) => x.id), ["b"]);
  const fresh = applyConversationChange(items, {
    id: "new", status: "ACTIVA", owner_id: "o", channel_account_id: "a",
    channel: "INSTAGRAM", last_message_at: hoursAgo(0), unread_count: 1,
  }, "activas");
  assert.equal(fresh[0].id, "new");
  assert.equal(fresh[0].unread_count, 1);
  assert.equal(applyConversationChange(items, { id: "z", status: "ACTIVA" }, "activas"), null);
});

test("el mensaje que vuelve de la base reemplaza al optimista en vez de duplicarlo", () => {
  const local = { id: "local-1", direction: "OUT", body: "hola", occurred_at: hoursAgo(0), local: "sending", attachments: [] };
  const saved = { id: "m1", direction: "OUT", body: "hola", occurred_at: hoursAgo(0), attachments: [] };
  const merged = upsertThreadMessage([local], saved);
  assert.deepEqual(merged.map((m) => m.id), ["m1"]);
  assert.equal(upsertThreadMessage(merged, saved).length, 1);
});

test("respuestas rápidas: {{nombre}}, búsqueda por título y formatos de audio", () => {
  assert.equal(fillQuickReply("Hola {{nombre}}, ¿cómo va?", "Ana Pérez", "ana"), "Hola Ana, ¿cómo va?");
  assert.equal(fillQuickReply("Hola {{nombre}}!", null, "juan.gomez"), "Hola juan!");
  const items = [
    { id: "1", kind: "TEXTO", title: "Precio", body: "cuesta", previewUrl: null, durationMs: null, useCount: 0 },
    { id: "2", kind: "AUDIO", title: "Saludo", body: null, previewUrl: null, durationMs: 4200, useCount: 3 },
  ];
  assert.deepEqual(matchQuickReplies(items, "sal").map((x) => x.id), ["2"]);
  assert.deepEqual(matchQuickReplies(items, "").map((x) => x.id), ["2", "1"]);
  assert.equal(audioMimeOf("", "nota.m4a"), "audio/mp4");
  assert.equal(audioMimeOf("audio/webm", "nota.webm"), null);
  assert.equal(formatDuration(65_000), "1:05");
});

test("etiquetas: etapa desde el catálogo o el texto, y normalización", () => {
  const labels = labelMap([{ tag: "manos-respondio", label: "Respondió MANOS", stage: "MOFU", sort_order: 1 }]);
  assert.equal(describeTag("manos-respondio", labels).label, "Respondió MANOS");
  assert.equal(describeTag("kw-fable", labels).label, "Palabra: fable");
  assert.equal(stageOf(["tofu", "manos-respondio"], labels), "MOFU");
  assert.equal(stageOf(["tofu", "lead-calificado"], labels), "BOFU");
  // "agenda" (la que ponen los workflows modelo TOFU/MOFU al calificar) también es BOFU.
  assert.equal(stageOf(["mofu", "agenda"], labels), "BOFU");
  assert.equal(normalizeTag("  Lead Calificado ñ "), "lead-calificado-n");
});

test("WAV: cabecera RIFF mono 16 bits y tamaño correcto", () => {
  const samples = resample(downmix([new Float32Array([0, 0.5, -0.5, 1]), new Float32Array([0, 0.5, -0.5, 1])]), 44_100, 22_050);
  const wav = encodeWav(samples, 22_050);
  const text = (offset) => String.fromCharCode(...wav.slice(offset, offset + 4));
  const view = new DataView(wav.buffer);
  assert.equal(text(0), "RIFF");
  assert.equal(text(8), "WAVE");
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 22_050);
  assert.equal(view.getUint32(40, true), samples.length * 2);
  assert.equal(wav.length, 44 + samples.length * 2);
});

test("etiquetas predefinidas: color, nombre, orden y filtro siempre presente", () => {
  const labels = labelMap([{ tag: "manos-respondio", label: "Respondió MANOS", stage: "MOFU", sort_order: 1 }]);
  assert.deepEqual(
    PRESET_TAGS.map((preset) => [preset.tag, preset.color]),
    [["agenda", "green"], ["negocio", "blue"], ["curioso", "red"], ["seguimiento", "yellow"], ["intervenir", "red"], ["no_agenda", "yellow"]],
  );
  // El texto es el que escriben los workflows; el nombre y el color salen del predefinido.
  assert.deepEqual(describeTag("negocio", labels), { tag: "negocio", label: "Negocio", stage: null, keyword: false, color: "blue" });
  assert.equal(describeTag("agenda", labels).color, "green");
  // Una etiqueta cualquiera no tiene color, tenga o no etapa.
  assert.equal(describeTag("manos-respondio", labels).color, null);
  assert.equal(describeTag("tofu", labels).color, null);
  // Las predefinidas van primero y en su orden, pase lo que pase con las demás.
  assert.deepEqual(
    orderTags(["kw-fable", "seguimiento", "manos-respondio", "curioso", "agenda"], labels).map((view) => view.tag),
    ["agenda", "curioso", "seguimiento", "manos-respondio", "kw-fable"],
  );
  // El filtro de la bandeja las muestra siempre, con 0 si nadie la tiene.
  assert.deepEqual(filterTags([{ tag: "tofu", count: 5 }, { tag: "negocio", count: 2 }]), [
    { tag: "agenda", count: 0 },
    { tag: "negocio", count: 2 },
    { tag: "curioso", count: 0 },
    { tag: "seguimiento", count: 0 },
    { tag: "intervenir", count: 0 },
    { tag: "no_agenda", count: 0 },
    { tag: "tofu", count: 5 },
  ]);
});

test("respuestas rápidas: documentos e imágenes que acepta Instagram", () => {
  assert.equal(fileMimeOf("image/png", "foto.png"), "image/png");
  assert.equal(fileMimeOf("image/jpg", "foto.jpg"), "image/jpeg");
  // Algunos sistemas suben sin tipo: se deduce de la extensión.
  assert.equal(fileMimeOf("", "Propuesta.PDF"), "application/pdf");
  assert.equal(fileMimeOf("application/octet-stream", "foto.jpeg"), "image/jpeg");
  // Lo que Instagram no acepta por DM se rechaza antes de subirlo.
  assert.equal(fileMimeOf("image/webp", "foto.webp"), null);
  assert.equal(fileMimeOf("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "propuesta.docx"), null);
  assert.equal(fileKindOf("image/gif"), "image");
  assert.equal(fileKindOf("application/pdf"), "document");
  assert.equal(fileSizeLimit("image/png"), 8 * 1024 * 1024);
  assert.equal(fileSizeLimit("application/pdf"), 25 * 1024 * 1024);
  assert.equal(formatFileSize(340 * 1024), "340 KB");
  assert.equal(formatFileSize(1.25 * 1024 * 1024), "1,3 MB");
  assert.equal(formatFileSize(0), "");
  assert.equal(sendableNoun({ kind: "AUDIO", mime: "audio/wav" }), "el audio");
  assert.equal(sendableNoun({ kind: "ARCHIVO", mime: "image/png" }), "la imagen");
  assert.equal(sendableNoun({ kind: "ARCHIVO", mime: "application/pdf" }), "el documento");
  // El buscador de la barra también encuentra un archivo por su nombre original.
  const items = [
    { id: "a", kind: "TEXTO", title: "Saludo", body: "Hola {{nombre}}", useCount: 0 },
    { id: "b", kind: "ARCHIVO", title: "Propuesta", body: null, fileName: "smokia-servicios.pdf", useCount: 0 },
  ];
  assert.deepEqual(matchQuickReplies(items, "servicios").map((x) => x.id), ["b"]);
});


test("una respuesta vieja no repone el visto ni una etiqueta y un DM posterior conserva su contador", () => {
  const stamp = "2026-12-15T01:29:00Z";
  const next = "2026-12-15T01:29:01Z";
  const before = { id: "a", status: "ACTIVA", unread_count: 2, last_inbound_at: stamp, tags: [] };
  const after = { ...before, unread_count: 0, tags: ["agenda"], tags_synced_at: next };
  assert.deepEqual(reconcileRow(after, before, stamp), after);
  const fresh = { ...after, last_inbound_at: next, unread_count: 1 };
  assert.deepEqual(reconcileRow(after, fresh, stamp), fresh);
  const other = { ...before, id: "b" };
  const rows = [after, other];
  const delta = { items: [{ ...after, status: "ARCHIVADA" }], delta: true };
  assert.deepEqual(reconcileList(rows, delta, "activas", new Map(), false), [other]);
  assert.equal(reconcileList(rows, { items: [], delta: true }, "activas", new Map(), false), rows);
});
