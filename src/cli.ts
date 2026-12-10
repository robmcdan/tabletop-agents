#!/usr/bin/env node
/**
 * tabletop-agents CLI: starts the local web server.
 *
 *   tsx src/cli.ts [--port 4321] [--mock] [--open]
 */
import { spawn } from "node:child_process";
import { DEFAULT_PORT, loadConfig, resolveApiKey } from "./config.js";
import { startServer } from "./server/index.js";
import type { CampaignApi } from "./server/api.js";
import type { GameEngine } from "./engine/types.js";

interface Args {
  port?: number;
  mock: boolean;
  open: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { mock: false, open: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--mock") args.mock = true;
    else if (a === "--open") args.open = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--port") {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v) || v < 0 || v > 65535) throw new Error(`--port needs an integer, got ${argv[i]}`);
      args.port = v;
    } else if (a.startsWith("--port=")) {
      const v = Number(a.slice("--port=".length));
      if (!Number.isInteger(v) || v < 0 || v > 65535) throw new Error(`--port needs an integer, got ${a}`);
      args.port = v;
    } else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const cmdArgs = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    const child = spawn(cmd, cmdArgs, { stdio: "ignore", detached: true });
    child.on("error", () => console.log(`Could not open a browser automatically; visit ${url}`));
    child.unref();
  } catch {
    console.log(`Could not open a browser automatically; visit ${url}`);
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`Usage: dnd [--port N] [--mock] [--open]

  --port N   Listen on port N (default ${DEFAULT_PORT}, or "port" in the config file)
  --mock     Use a fake engine and in-memory campaigns; no tokens are spent
  --open     Open the UI in your browser
`);
    return;
  }

  const config = await loadConfig();
  const port = args.port ?? config.port ?? DEFAULT_PORT;

  let createEngine: (slug: string) => Promise<GameEngine>;
  let campaigns: CampaignApi;
  if (args.mock) {
    const { createMockEngine } = await import("./engine/mock.js");
    const { createMockCampaignApi } = await import("./server/mock-api.js");
    createEngine = async (slug) => createMockEngine(slug);
    campaigns = createMockCampaignApi();
    console.log("Mock mode: fake engine, in-memory campaigns, no API calls.");
  } else {
    const engineMod = await import("./engine/index.js");
    const campaignMod = await import("./campaign/api.js");
    const apiKey = resolveApiKey(config);
    createEngine = (slug) => engineMod.createEngine(slug, { apiKey });
    campaigns = campaignMod.campaignApi();
  }

  const running = await startServer({ port, host: "127.0.0.1", createEngine, campaigns });
  console.log(`\n  Tabletop Agents is running at ${running.url}\n`);
  if (args.open) openBrowser(running.url);

  const shutdown = (): void => {
    console.log("\nShutting down...");
    void running.close().then(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
