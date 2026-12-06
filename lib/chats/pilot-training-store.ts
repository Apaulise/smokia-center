import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

import { pilotFeedbackRecord, type PilotFeedback } from "@/lib/chats/pilot-training";

const pending = new Map<string, Promise<unknown>>();
const directory = join(process.env.LOCALAPPDATA || homedir(), "ALTAB", "instagram-pilot");
const recordsSchema = z.array(pilotFeedbackRecord);

export async function readPilotFeedback(accountId: string) {
  const path = join(directory, `${accountId}.json`);
  try {
    return recordsSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function savePilotFeedback(accountId: string, record: PilotFeedback) {
  const write = (pending.get(accountId) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const records = await readPilotFeedback(accountId);
    const next = [record, ...records.filter((previous) => previous.chatId !== record.chatId)].slice(0, 200);
    await mkdir(directory, { recursive: true });
    const temporary = join(directory, `${accountId}-${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, JSON.stringify(next), { flag: "wx", mode: 0o600 });
      await rename(temporary, join(directory, `${accountId}.json`));
    } finally {
      await rm(temporary, { force: true });
    }
  });
  pending.set(accountId, write);
  try {
    await write;
  } finally {
    if (pending.get(accountId) === write) pending.delete(accountId);
  }
}
