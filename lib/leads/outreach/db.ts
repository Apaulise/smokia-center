import type { SupabaseClient } from "@supabase/supabase-js";
import type { SalesAngle } from "@/lib/leads/ai/angles";
import type { Database } from "@/lib/supabase/database.types";

export type OutreachState = "pending" | "approved" | "sent";

export type OutreachDraft = {
  id: string;
  owner_id: string;
  lead_id: string;
  generated_body: string;
  body: string;
  angle: SalesAngle;
  variant: number;
  source_agent: string | null;
  state: OutreachState;
  revision: number;
  message_id: string | null;
};

export type OutreachRow = {
  lead_id: string;
  lead_name: string;
  eligible: boolean;
  draft_id: string | null;
  body: string | null;
  state: OutreachState | null;
  revision: number | null;
};

type OutreachDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      crm_outreach_drafts: {
        Row: OutreachDraft;
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Functions: Database["public"]["Functions"] & {
      crm_cold_outreach_eligible: {
        Args: { p_owner: string; p_lead: string };
        Returns: boolean;
      };
      crm_queue_cold_outreach: {
        Args: { p_owner: string; p_lead: string; p_body: string; p_angle: SalesAngle; p_variant: number; p_agent: string | null };
        Returns: OutreachDraft | null;
      };
      crm_list_cold_outreach: {
        Args: { p_list: string; p_name: string; p_state: string };
        Returns: OutreachRow[];
      };
      crm_decide_cold_outreach: {
        Args: { p_id: string; p_revision: number; p_action: string; p_body: string | null; p_edit_distance: number | null };
        Returns: boolean;
      };
    };
  };
};

export function asOutreach(client: SupabaseClient<Database>) {
  return client as unknown as SupabaseClient<OutreachDatabase>;
}
