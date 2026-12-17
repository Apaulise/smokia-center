import { readOpenBot } from "@/lib/openbot/http";

export function GET(request: Request) {
  return readOpenBot(request);
}
