import { readOpenBot } from "@/lib/openbot/http";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return readOpenBot(request, (await ctx.params).id);
}
