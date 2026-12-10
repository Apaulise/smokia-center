import type { SupabaseClient } from "@supabase/supabase-js";

import type { ContentClassification, ContentSnapshot } from "@/lib/brand/content-analytics";
import type { Database, Json } from "@/lib/supabase/database.types";

// Regenerate the database types after deploying the analytics migration.
type Tables = Database["public"]["Tables"];
type Post = Tables["brand_posts"];
type AnalyticsDatabase = Database & {
  public: {
    Tables: {
      brand_posts: Post & {
        Row: Post["Row"] & ContentClassification;
        Insert: Post["Insert"] & Partial<ContentClassification>;
        Update: Post["Update"] & Partial<ContentClassification>;
      };
    };
    Functions: {
      agency_instagram_content_snapshots: {
        Args: { p_from: string; p_to: string; p_as_of: string };
        Returns: ContentSnapshot[];
      };
      instagram_content_funnel_report: {
        Args: { p_from: string; p_to: string; p_kind?: string; p_face?: string; p_stage?: string };
        Returns: Json;
      };
    };
  };
};

export function asContentAnalytics(client: SupabaseClient<Database>) {
  return client as unknown as SupabaseClient<AnalyticsDatabase>;
}