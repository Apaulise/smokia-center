import { OpenBotAlert } from "@/components/settings/openbot-alert";
import { hookKey } from "@/lib/openbot/intervention";
import { createClient, requireUser } from "@/lib/supabase/server";
import type { ChannelAccountView } from "@/lib/chats/queries";

export async function OpenBotAlerts({ accounts }: { accounts: ChannelAccountView[] }) {
  const instagram = accounts.filter(a => a.channel === "INSTAGRAM" && a.status === "ACTIVA");
  if (!instagram.length || process.env.VERCEL_ENV !== "production") return null;
  const user = await requireUser();
  const db = await createClient();
  const { data, error } = await db.from("settings").select("key").eq("owner_id", user.id)
    .in("key", instagram.map(a => hookKey(a.id)));
  if (error) return <p>No se pudo verificar la conexión de avisos.</p>;
  return instagram.map(a => <OpenBotAlert key={a.id} id={a.id} name={a.handle ?? a.display_name ?? "Instagram"}
    connected={data.some(row => row.key === hookKey(a.id))} />);
}
