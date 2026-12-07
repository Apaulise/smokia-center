import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { BillingEntry, BillingInput } from "./model";

type BillingDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      crm_billing_entries: {
        Row: BillingEntry;
        Insert: BillingInput;
        Update: Partial<BillingInput>;
        Relationships: [];
      };
    };
    Functions: Database["public"]["Functions"] & {
      crm_billing_collected: {
        Args: { p_currency: string; p_from: string; p_to: string };
        Returns: number;
      };
    };
  };
};

export function asBilling(client: SupabaseClient<Database>) {
  return client as unknown as SupabaseClient<BillingDatabase>;
}
