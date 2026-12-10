import type { SupabaseClient } from "@supabase/supabase-js";
import type { TelegramAlert } from "@/lib/crm/telegram/messages";

export type TelegramStatus = {
  linked: boolean;
  active: boolean;
  instagram_account_id: string | null;
  call_alerts: boolean;
  task_alerts: boolean;
  last_sent_at: string | null;
  last_error: string | null;
};
export type TelegramDelivery = TelegramAlert & {
  owner_id: string;
  event_key: string;
  chat_id: number;
  attempts: number;
};

type TelegramSchema = {
  public: {
    Tables: Record<never, never>;
    Views: Record<never, never>;
    Functions: {
      crm_telegram_status: { Args: Record<never, never>; Returns: TelegramStatus[] };
      crm_telegram_configure: {
        Args: { p_account: string | null; p_calls: boolean; p_tasks: boolean };
        Returns: boolean;
      };
      crm_telegram_pair_start: { Args: { p_hash: string }; Returns: boolean };
      crm_telegram_pair_finish: { Args: { p_hash: string; p_chat: number }; Returns: boolean };
      crm_telegram_pause: { Args: Record<never, never>; Returns: undefined };
      crm_telegram_unlink: { Args: Record<never, never>; Returns: undefined };
      crm_telegram_acquire: { Args: { p_run: string }; Returns: boolean };
      crm_telegram_claim: { Args: { p_run: string }; Returns: TelegramDelivery[] };
      crm_telegram_record: {
        Args: {
          p_run: string; p_owner: string; p_event: string;
          p_error: string | null; p_retry_seconds: number | null; p_block_seconds: number;
        };
        Returns: boolean;
      };
      crm_telegram_release: { Args: { p_run: string }; Returns: undefined };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};

export function asTelegram(db: unknown): SupabaseClient<TelegramSchema> {
  return db as SupabaseClient<TelegramSchema>;
}
