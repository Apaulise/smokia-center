import "server-only";

import { z } from "zod";
import { pilotProposal } from "@/lib/chats/assistant-review";
import { PILOT_DELIVERIES } from "@/lib/chats/pilot";

const status = z.object({
  status: z.string(),
  review: pilotProposal.extend({
    revision: z.string(),
    delivery: z.enum(PILOT_DELIVERIES).optional(),
    criteriaUsed: z.number().optional(),
    historyExamplesUsed: z.number().optional(),
    historyStyleSampleSize: z.number().optional(),
  }).nullable(),
});

export type PilotHubStatus = z.infer<typeof status>;

export async function readPilotHubStatus(chatId: string): Promise<PilotHubStatus> {
  const token = process.env.CHAT_PILOT_HUB_TOKEN;
  try {
    const response = await fetch(`http://127.0.0.1:18080/v1/integrations/instagram/pilot/latest?chat=${encodeURIComponent(chatId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
      redirect: "error",
    });
    if (response.ok) return status.parse(await response.json());
  } catch {
    return { status: "unavailable", review: null };
  }
  return { status: "unavailable", review: null };
}
