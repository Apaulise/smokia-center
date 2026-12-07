import { z } from "zod";

const automationSchema = z.object({
  id: z.string().min(1),
  accountId: z.string().min(1),
  platform: z.literal("instagram"),
  trigger: z.literal("comment").optional(),
  platformPostId: z.string().min(1),
});

const logSchema = z.object({
  id: z.string().min(1),
  commentId: z.string().min(1),
  commenterId: z.string().min(1),
  source: z.literal("comment").nullish(),
  status: z.enum(["sent", "gated"]),
  createdAt: z.iso.datetime({ offset: true }),
});

export function commentAutomationForAccount(raw: unknown, accountId: string) {
  const automation = automationSchema.safeParse(raw);
  return automation.success && automation.data.accountId === accountId ? automation.data : null;
}

export function selectCommentAttributions(raw: unknown, logs: unknown[], commentIds: Set<string>, accountId: string) {
  const automation = commentAutomationForAccount(raw, accountId);
  if (!automation) return [];
  return logs.flatMap((rawLog) => {
    const log = logSchema.safeParse(rawLog);
    if (!log.success || !commentIds.has(log.data.commentId)) return [];
    return [{
      provider_id: log.data.id,
      provider_automation_id: automation.id,
      platform_comment_id: log.data.commentId,
      platform_post_id: automation.platformPostId,
      participant_external_id: log.data.commenterId,
      occurred_at: new Date(log.data.createdAt).toISOString(),
    }];
  });
}
