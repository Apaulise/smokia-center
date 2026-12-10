import assert from "node:assert/strict";
import { test } from "node:test";

import { analyzeContent, contentWindow, parseContentFilters } from "../lib/brand/content-analytics.ts";

function snapshot(post_id, overrides = {}) {
  return {
    post_id,
    kind: "REEL",
    caption: null,
    published_at: "2026-12-07T15:00:00Z",
    captured_on: "2026-12-08",
    face_visible: null,
    editorial_stage: null,
    stage_source: null,
    views: null,
    likes: null,
    comments: null,
    ...overrides,
  };
}

test("filters compose and only video formats participate in the face breakdown", () => {
  const posts = [
    snapshot("confirmed", { face_visible: true, editorial_stage: "TOFU", views: 15, likes: 0, comments: 3 }),
    snapshot("unknown", { editorial_stage: "TOFU", views: 100, comments: 0 }),
    snapshot("no", { face_visible: false, editorial_stage: "BOFU", views: 25, likes: 7 }),
    snapshot("still", { kind: "POST", editorial_stage: "TOFU", views: 50 }),
  ];
  const all = analyzeContent(posts, parseContentFilters({}));
  assert.equal(all.count, 4);
  assert.deepEqual(all.metrics, {
    views: { total: 190, observed: 4 },
    likes: { total: 7, observed: 2 },
    comments: { total: 3, observed: 2 },
  });
  assert.deepEqual(all.groups.map(({ kind, faces }) => [kind, faces.map(({ face, count }) => [face, count])]), [
    ["REEL", [["yes", 1], ["no", 1], ["unknown", 1]]],
    ["POST", []],
  ]);
  const selected = analyzeContent(posts, parseContentFilters({ etapa: "TOFU", cara: "yes", formato: "REEL" }));
  assert.equal(selected.count, 1);
  assert.equal(selected.ranked[0].post_id, "confirmed");
  assert.deepEqual(selected.metrics.likes, { total: 0, observed: 1 });
  const unreviewed = analyzeContent(posts, parseContentFilters({ cara: "unknown" }));
  assert.deepEqual(unreviewed.ranked.map(({ post_id }) => post_id), ["unknown"]);
  assert.deepEqual(unreviewed.metrics.likes, { total: 0, observed: 0 });
});

test("ranking uses the selected metric across the full cohort and preserves unknown values", () => {
  const posts = Array.from({ length: 502 }, (_, index) => snapshot(String(index), { likes: 0 }));
  posts[0] = snapshot("first", { likes: null, published_at: "2026-12-08T16:00:00Z" });
  posts[501] = snapshot("last", { likes: 10, published_at: "2026-12-01T15:00:00Z" });
  const result = analyzeContent(posts, parseContentFilters({ orden: "likes" }));
  assert.equal(result.ranked.length, 502);
  assert.equal(result.ranked[0].post_id, "last");
  assert.equal(result.ranked.at(-1).post_id, "first");
  assert.deepEqual(result.metrics.likes, { total: 10, observed: 501 });
});

test("the publication cohort starts at Buenos Aires midnight; capture dates remain UTC", () => {
  assert.deepEqual(contentWindow(7, new Date("2026-12-08T01:00:00Z")), {
    days: 7,
    from: "2026-12-01T03:00:00.000Z",
    to: "2026-12-08T01:00:00.000Z",
    snapshotDay: "2026-12-08",
  });
  assert.deepEqual(parseContentFilters({ formato: ["REEL", "POST"], cara: "invalid", etapa: "otro", orden: "x" }), {
    kind: null, face: null, stage: null, rank: "views",
  });
});