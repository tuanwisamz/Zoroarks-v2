// Starts Next.js with two project rules applied for everyone who runs it:
// it listens on this computer only, and it sends no usage data.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const [command = "dev", ...rest] = process.argv.slice(2);
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const serves = command === "dev" || command === "start";
const args = [nextBin, command, ...(serves ? ["--hostname", "127.0.0.1"] : []), ...rest];

const child = spawn(process.execPath, args, {
  stdio: "inherit",
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code) => process.exit(code ?? 1));
