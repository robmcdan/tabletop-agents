// Resume an existing campaign after a process restart and play one more beat.
// Spends tokens. Run: npx tsx scripts/smoke-resume.ts <slug> [root]
import { createEngine } from "../src/engine/index.js";
import { resolveApiKey } from "../src/config.js";

const slug = process.argv[2];
const root = process.argv[3] ?? "/tmp/dnd-smoke-campaigns";
if (!slug) throw new Error("usage: smoke-resume <slug> [root]");
const engine = await createEngine(slug, { campaignsRoot: root, apiKey: resolveApiKey() });
let resolveTurn: (() => void) | undefined;
const nextTurn = () => new Promise<void>((r) => (resolveTurn = r));
engine.subscribe((e) => {
  if (e.type === "stream") return;
  if (e.type === "message") console.log(`\n[${e.from}] ${e.text.slice(0, 1000)}`);
  else if (e.type === "status") console.log(`  (${e.from}: ${e.state}${e.detail ? " " + e.detail : ""})`);
  else if (e.type === "turn_end") { console.log(`== turn end, cost $${e.costUsd.toFixed(3)}`); resolveTurn?.(); }
  else if (e.type === "error") console.log("!! error", e.message);
  else if (e.type === "state") console.log(`  [state agents=${JSON.stringify(e.state.agentIds)} session=${e.state.coordinatorSessionId?.slice(0, 8)}]`);
});
const timeout = (ms: number) => new Promise<void>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms));
try {
  await engine.start();
  const snap = engine.snapshot();
  console.log("resuming session", snap.state.coordinatorSessionId, "agents", JSON.stringify(snap.state.agentIds), "log lines", snap.log.length);
  const t = nextTurn();
  engine.send({ type: "say", text: "We're back. Quick recap, then: I tell Ada I'll take the job, and I ask Bram quietly what he makes of the rider.", to: ["table"] });
  await Promise.race([t, timeout(600_000)]);
  const t2 = nextTurn();
  await Promise.race([t2, new Promise<void>((r) => setTimeout(r, 120_000))]);
  const t3 = nextTurn();
  await Promise.race([t3, new Promise<void>((r) => setTimeout(r, 90_000))]);
} catch (err) {
  console.error("FAILED", err);
} finally {
  await engine.stop();
  console.log("stopped");
  process.exit(0);
}
