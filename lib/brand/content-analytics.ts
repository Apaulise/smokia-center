import { addDaysIso, isoDateToUtcInstant, todayIso } from "@/lib/leads/calendar";
import type { BrandPostKind } from "@/lib/brand/sources/types";

export const contentKinds = ["REEL", "POST", "CARRUSEL", "HISTORIA", "VIDEO", "SHORT"] as const satisfies readonly BrandPostKind[];
export const videoKinds = new Set<BrandPostKind>(["REEL", "VIDEO", "SHORT"]);
export const editorialStages = ["TOFU", "MOFU", "BOFU"] as const;
export const faceOptions = ["yes", "no", "unknown"] as const;
export const contentMetrics = ["views", "likes", "comments"] as const;

export type EditorialStage = (typeof editorialStages)[number];
export type FaceFilter = (typeof faceOptions)[number];
export type ContentMetric = (typeof contentMetrics)[number];

export const editorialStageLabels: Record<EditorialStage, string> = {
  TOFU: "TOFU · Descubrimiento",
  MOFU: "MOFU · Consideración",
  BOFU: "BOFU · Decisión",
};

export const faceLabels: Record<FaceFilter, string> = {
  yes: "Con cara",
  no: "Sin cara",
  unknown: "Cara sin clasificar",
};

export const contentMetricLabels: Record<ContentMetric, string> = {
  views: "Vistas",
  likes: "Likes",
  comments: "Comentarios",
};

export type ContentClassification = {
  face_visible: boolean | null;
  editorial_stage: EditorialStage | null;
};

export type ContentSnapshot = ContentClassification & {
  post_id: string;
  published_at: string;
  captured_on: string | null;
  stage_source: "manual" | "automation" | null;
  caption: string | null;
  kind: BrandPostKind;
} & Record<ContentMetric, number | null>;

export type ContentFilters = {
  kind: BrandPostKind | null;
  face: FaceFilter | null;
  stage: EditorialStage | "unknown" | null;
  rank: ContentMetric;
};

function option<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return allowed.find((candidate) => candidate === value) ?? null;
}

export function parseContentFilters(params: Record<string, unknown>): ContentFilters {
  return {
    kind: option(params.formato, contentKinds),
    face: option(params.cara, faceOptions),
    stage: option(params.etapa, [...editorialStages, "unknown"] as const),
    rank: option(params.orden, contentMetrics) ?? "views",
  };
}

export function contentWindow(days: 7 | 30 | 90, now = new Date()) {
  return {
    days,
    from: isoDateToUtcInstant(addDaysIso(todayIso(now), 1 - days)),
    to: now.toISOString(),
    // The importer stores snapshot dates in UTC.
    snapshotDay: now.toISOString().slice(0, 10),
  };
}

export function faceOf(value: boolean | null): FaceFilter {
  return value === null ? "unknown" : value ? "yes" : "no";
}

export function summarizeContent(posts: ContentSnapshot[]) {
  const summary = {
    views: { total: 0, observed: 0 },
    likes: { total: 0, observed: 0 },
    comments: { total: 0, observed: 0 },
  };
  for (const post of posts) {
    for (const key of contentMetrics) {
      const value = post[key];
      if (value === null) continue;
      summary[key].total += value;
      summary[key].observed++;
    }
  }
  return { count: posts.length, metrics: summary };
}

export function analyzeContent(posts: ContentSnapshot[], filters: ContentFilters) {
  const selected = posts.filter((post) => (
    (!filters.kind || post.kind === filters.kind)
    && (!filters.face || (videoKinds.has(post.kind) && faceOf(post.face_visible) === filters.face))
    && (!filters.stage || (post.editorial_stage ?? "unknown") === filters.stage)
  ));
  const groups = contentKinds.flatMap((kind) => {
    const matches = selected.filter((post) => post.kind === kind);
    if (!matches.length) return [];
    const faces = videoKinds.has(kind) && !filters.face ? faceOptions.flatMap((face) => {
      const withFace = matches.filter((post) => faceOf(post.face_visible) === face);
      return withFace.length ? [{ face, ...summarizeContent(withFace) }] : [];
    }) : [];
    return [{ kind, faces, ...summarizeContent(matches) }];
  });
  const ranked = selected.toSorted((a, b) => {
    const byMetric = (b[filters.rank] ?? -1) - (a[filters.rank] ?? -1);
    return byMetric || Date.parse(b.published_at) - Date.parse(a.published_at) || a.post_id.localeCompare(b.post_id);
  });
  return { ...summarizeContent(selected), groups, ranked };
}