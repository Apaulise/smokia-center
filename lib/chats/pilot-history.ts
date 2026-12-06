type HistoryThread = {
  id: string;
  participant_name: string | null;
  participant_handle: string | null;
  tags: string[];
};

export type HistoryMessage = {
  id: string;
  conversation_id: string;
  direction: "IN" | "OUT";
  origin: string;
  sent_by: string | null;
  occurred_at: string;
  body: string | null;
};

export type PilotHistoryExample = {
  chatId: string;
  at: string;
  signals: string[];
  context: string;
  reply: string;
};

export const HISTORY_REPLY_WINDOW = 72 * 60 * 60 * 1000;
const OMIT_WORDS = new Set("hola buenas buenos dias como estas para este esta esto gracias dale equipo tengo tiene estoy somos desde vamos tambien puede pueden podemos queres quiero gustaria recurso consulta mensaje nosotros ustedes podria sobre donde ahora ejemplo todavia entonces porque seria hacer podes puedo hacer con mas que cuando cual pueden buen bien tener nuestro vuestra interesado".split(" "));

function tokens(text: string) {
  return new Set((text.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").match(/\p{L}{4,}/gu) ?? [])
    .filter((word) => !OMIT_WORDS.has(word)));
}

function anonymize(text: string, thread: HistoryThread) {
  const names = [thread.participant_name, thread.participant_name?.trim().split(/\s+/)[0], thread.participant_handle]
    .filter((name): name is string => Boolean(name && name.length >= 3));
  const cleaned = text
    .replace(/https?:\/\/\S+|www\.\S+/gi, "[enlace]")
    .replace(/[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/giu, "[correo]")
    .replace(/@[\w.]+/g, "[usuario]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[teléfono]");
  return names.reduce((value, name) => value.replace(
    new RegExp(`(?<![\\p{L}\\p{N}_])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "giu"),
    "[contacto]",
  ), cleaned).trim();
}

export function isVerifiedPilotReply(message: HistoryMessage) {
  return message.direction === "OUT" && message.origin === "CRM" && Boolean(message.sent_by && message.body?.trim());
}

export function summarizePilotReplyStyle(messages: HistoryMessage[]) {
  const texts = messages.filter(isVerifiedPilotReply).map(({ body }) => body!.trim());
  if (!texts.length) return null;
  const wordCounts = texts.map((text) => text.split(/\s+/).length).sort((a, b) => a - b);
  return {
    sampleSize: texts.length,
    typicalWordCount: wordCounts[Math.floor(wordCounts.length / 2)],
    percentWithQuestion: Math.round(texts.filter((text) => /[?¿]/.test(text)).length * 100 / texts.length),
  };
}

export function buildPilotHistoryExamples(threads: HistoryThread[], messages: HistoryMessage[]) {
  const byChat = new Map<string, HistoryMessage[]>();
  for (const message of messages) {
    const chat = byChat.get(message.conversation_id) ?? [];
    chat.push(message);
    byChat.set(message.conversation_id, chat);
  }

  const examples: PilotHistoryExample[] = [];
  for (const thread of threads) {
    const history = byChat.get(thread.id)?.sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id)) ?? [];
    let inbound: HistoryMessage | null = null;
    for (const message of history) {
      if (message.direction === "IN") {
        inbound = message.body?.trim() ? message : null;
        continue;
      }
      if (!isVerifiedPilotReply(message) || !inbound) continue;
      const elapsed = Date.parse(message.occurred_at) - Date.parse(inbound.occurred_at);
      if (elapsed >= 0 && elapsed <= HISTORY_REPLY_WINDOW) {
        examples.push({
          chatId: thread.id, at: message.occurred_at, signals: thread.tags,
          context: anonymize(inbound.body!, thread).slice(0, 220),
          reply: anonymize(message.body!, thread).slice(0, 280),
        });
      }
      inbound = null;
    }
  }
  return examples;
}

export function selectPilotHistoryExamples(examples: PilotHistoryExample[], chatId: string, signals: string[], context: string) {
  const words = tokens(context);
  const ranked = examples.filter((example) => example.chatId !== chatId)
    .map((example) => {
      const shared = [...tokens(example.context)].filter((word) => words.has(word)).length;
      const labeled = example.signals.some((tag) => signals.includes(tag));
      return { example, score: shared >= 2 || (shared === 1 && labeled) ? shared * 2 + Number(labeled) : 0 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.example.at.localeCompare(a.example.at));

  const seen = new Set<string>();
  return ranked.filter(({ example }) => {
    if (seen.has(example.chatId)) return false;
    seen.add(example.chatId);
    return true;
  }).slice(0, 2).map(({ example }) => ({ context: example.context, reply: example.reply }));
}
