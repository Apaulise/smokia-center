import { LoginScreen } from "./login-screen";
import { CHAT_PILOT_PATH, isChatPilot } from "@/lib/chats/pilot";

export const metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const pilot = isChatPilot();
  const next = pilot ? CHAT_PILOT_PATH : (typeof params.next === "string" ? params.next : "/");
  const error =
    params.error === undefined ? null : params.error === "not_allowed" ? "not_allowed" : "failed";

  return <LoginScreen next={next} error={error} existingAccountOnly={pilot} />;
}
