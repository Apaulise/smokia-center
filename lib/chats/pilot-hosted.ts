import { z } from "zod";

export const HOSTED_PILOT_KEY = "instagram_hub_pilot";
export const hostedPilotBinding = (ownerId: string) => `${HOSTED_PILOT_KEY}:${ownerId}`;

export const hostedPilotConfig = z.object({
  mode: z.enum(["off", "observe", "auto"]),
  token: z.string().min(32).max(256),
  accountId: z.uuid(),
  chatId: z.uuid(),
  autoFrom: z.iso.datetime({ offset: true }),
  scope: z.enum(["single", "new_chats"]).default("single"),
  newChatsFrom: z.iso.datetime({ offset: true }).optional(),
}).refine((config) => config.scope !== "new_chats" || !!config.newChatsFrom, { path: ["newChatsFrom"] });

export type HostedPilotConfig = z.infer<typeof hostedPilotConfig>;

export function matchesNewChatCutoff(cutoff: string, createdAt: string, firstMessageAt: string | null | undefined) {
  const start = Date.parse(cutoff);
  return Date.parse(createdAt) >= start && Date.parse(firstMessageAt ?? "") >= start;
}
