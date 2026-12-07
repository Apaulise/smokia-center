import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";

type BriefRow = {
  note_id: string;
  brief: Json;
  edit_version: string;
  project_id: string | null;
};

type Schema = Database["public"];
type FathomDatabase = Omit<Database, "public"> & {
  public: Omit<Schema, "Tables" | "Functions"> & {
    Tables: Schema["Tables"] & {
      crm_fathom_project_briefs: {
        Row: BriefRow;
        Insert: never;
        Update: never;
        Relationships: [
          { foreignKeyName: "crm_fathom_project_briefs_note_id_fkey"; columns: ["note_id"]; isOneToOne: true;
            referencedRelation: "crm_meeting_notes"; referencedColumns: ["id"] },
        ];
      };
    };
    Functions: Schema["Functions"] & {
      crm_write_fathom_project_brief: {
        Args: { p_note_id: string; p_brief: Json; p_confirm: boolean; p_expected_version?: string };
        Returns: BriefRow;
      };
    };
  };
};

export function asFathomCrm(db: SupabaseClient<Database>): SupabaseClient<FathomDatabase> {
  return db as unknown as SupabaseClient<FathomDatabase>;
}
