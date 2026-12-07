import test from "node:test";
import assert from "node:assert/strict";
import { selectCommentAttributions } from "../lib/chats/content-attribution-source.ts";
import { parseWebhookEvent } from "../lib/chats/webhook.ts";

const config = { id: "automation-1", accountId: "zernio-account-1", platform: "instagram", trigger: "comment", platformPostId: "post-1" };
const log = { id: "log-1", commentId: "comment-1", commenterId: "991", status: "sent", source: "comment", createdAt: "2026-12-06T17:43:00.000Z" };

test("attributes a sent DM only when Zernio proves the exact comment on the exact post", () => {
  assert.deepEqual(selectCommentAttributions(config, [log], new Set(["comment-1"]), "zernio-account-1"), [{
    provider_id: "log-1", provider_automation_id: "automation-1", platform_post_id: "post-1",
    platform_comment_id: "comment-1", participant_external_id: "991", occurred_at: log.createdAt,
  }]);
  assert.deepEqual(selectCommentAttributions(config, [log], new Set(["comment-2"]), "zernio-account-1"), []);
  assert.deepEqual(selectCommentAttributions(config, [log], new Set(["comment-1"]), "another-account"), []);
});

test("ignores generic DMs, non-comment triggers, unsent notifications and malformed IDs or timestamps", () => {
  const denied = [
    { ...log, source: "dm" }, { ...log, status: "failed" }, { ...log, status: "pending" },
    { ...log, commenterId: "" }, { ...log, createdAt: "invalid" },
  ];
  assert.deepEqual(selectCommentAttributions(config, denied, new Set(["comment-1"]), "zernio-account-1"), []);
  assert.deepEqual(selectCommentAttributions({ ...config, trigger: "story_reply" }, [log], new Set(["comment-1"]), "zernio-account-1"), []);
  assert.deepEqual(selectCommentAttributions({ ...config, platformPostId: undefined }, [log], new Set(["comment-1"]), "zernio-account-1"), []);
});

test("accepts Zernio's sent follow-gate and legacy null source when the exact comment is independently verified", () => {
  const confirmed = [{ ...log, status: "gated", source: null }];
  assert.equal(selectCommentAttributions(config, confirmed, new Set(["comment-1"]), "zernio-account-1").length, 1);
});

test("retains a signed outgoing message's explicit provider lineage without guessing from generic origins", () => {
  const envelope = {
    event: "message.sent",
    account: { id: "account-1" },
    conversation: { platformConversationId: "thread-1" },
    message: { direction: "outgoing", platformMessageId: "message-1", sentAt: log.createdAt },
  };
  const collect = (messageFields, fields = {}) => parseWebhookEvent({
    ...envelope, ...fields, message: { ...envelope.message, ...messageFields },
  }).message?.contentSource;
  assert.deepEqual(collect({ sentVia: "comment_automation", automationId: "auto-1" }), {
    kind: "automation_dm", id: "auto-1", executionId: null,
  });
  assert.deepEqual(collect({ sentVia: "workflow", workflowId: "flow-1", executionId: "run-1" }), {
    kind: "workflow", id: "flow-1", executionId: "run-1",
  });
  assert.equal(collect({ sentVia: "workflow" }), undefined);
  assert.equal(collect({ sentVia: "broadcast", automationId: "auto-1" }), undefined);
  assert.equal(collect({ sentVia: "workflow", workflowId: 123 }), undefined);
  assert.equal(collect({ sentVia: "workflow", workflowId: "flow-1" }, { test: true }), undefined);
});
