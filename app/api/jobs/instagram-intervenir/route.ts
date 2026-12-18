import { handleCallback } from "@vercel/queue";
import { processIntervention } from "@/lib/openbot/dispatch";
import { retryDelivery } from "@/lib/openbot/intervention";

export const POST = handleCallback(processIntervention, {
  retry: (error, metadata) => retryDelivery(error, metadata.deliveryCount),
});
