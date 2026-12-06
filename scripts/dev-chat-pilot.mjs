import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");

const child = spawn(process.execPath, [next, "dev", "--hostname", "127.0.0.1", "--port", "3000"], {
  env: {
    ...process.env,
    CHAT_PILOT_LOCAL: "1",
    CHAT_PILOT_INSTAGRAM_HANDLE: process.env.CHAT_PILOT_INSTAGRAM_HANDLE || "agustinpaulise",
    NEXT_BUILD_DIST_DIR: ".next/pilot",
    SUPABASE_SERVICE_ROLE_KEY: "disabled-for-local-pilot",
  },
  stdio: "inherit",
});

child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
