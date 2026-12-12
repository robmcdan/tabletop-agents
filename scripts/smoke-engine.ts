// Live end-to-end check: create a quick-start campaign and play one beat.
// Spends tokens. Run: npx tsx scripts/smoke-engine.ts [human-dm|agent-dm]
import { campaignApi } from "../src/campaign/api.js";
import { createEngine } from "../src/engine/index.js";
import { resolveApiKey } from "../src/config.js";

const mode = (process.argv[2] ?? "agent-dm") as "agent-dm" | "human-dm";
const root = process.env.DND_SMOKE_ROOT ?? "/tmp/dnd-smoke-campaigns";
const api = campaignApi(root);
const fresh = process.argv.includes("--fresh");
const { slug } = await api.create(fresh
  ? { name: `Fresh ${mode} ${Date.now().toString(36)}`, mode, partySize: 2, prompt: "A lighthouse on a cliff whose keeper has stopped answering letters. Small coastal village, slow dread, level 1." }
  : {
    name: `Smoke ${mode} ${Date.now().toString(36)}`, mode, partySize: 2,
    libraryCampaign: "the-salt-road", libraryCharacter: mode === "agent-dm" ? "kestrel-vane" : undefined, libraryParty: true,
  });
console.log("campaign", slug, "root", root);
const t0 = Date.now();
const engine = await createEngine(slug, { campaignsRoot: root, apiKey: resolveApiKey() });
let resolveTurn: (() => void) | undefined;
const nextTurn = () => new Promise<void>((r) => (resolveTurn = r));
engine.subscribe((e) => {
  if (e.type === "stream") return;
  if (e.type === "line") console.log(`\n  LINE +${((Date.now() - t0) / 1000).toFixed(0)}s ${e.line.live ? "live " : "script "}${e.line.private ? "private " : ""}${e.line.speakerName}: ${e.line.text.slice(0, 100)}`);
  if (e.type === "message") console.log(`\n[${e.from}] ${e.text.slice(0, 300)}`);
  else if (e.type === "status") console.log(`  (${e.from}: ${e.state}${e.detail ? " " + e.detail : ""})`);
  else if (e.type === "turn_end") { console.log(`== turn end, cost $${e.costUsd.toFixed(3)}`); resolveTurn?.(); }
  else if (e.type === "error") console.log("!! error", e.message);
  else if (e.type === "sheet") console.log(`  [sheet ${e.sheet.id} hp ${e.sheet.hp.current}/${e.sheet.hp.max}]`);
  else if (e.type === "state") console.log(`  [state agents=${JSON.stringify(e.state.agentIds)} scene=${e.state.scene.slice(0, 60)}]`);
});
const timeout = (ms: number) => new Promise<void>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms));
try {
  const t = nextTurn();
  await engine.start();
  await Promise.race([t, timeout(600_000)]);
  const t2 = nextTurn();
  engine.send({ type: "say", text: mode === "agent-dm"
    ? "I walk up to the widow and ask, as politely as I can manage, what is really in the coffin."
    : "You are gathered at the Saltquay gate at dawn. The widow Marren stands by a cart with a lead-sealed coffin on it and asks which of you is in charge. What do you do?" });
  await Promise.race([t2, timeout(600_000)]);
  // SendMessage replies can arrive in follow-on turns; give them a moment.
  const t3 = nextTurn();
  await Promise.race([t3, new Promise<void>((r) => setTimeout(r, 90_000))]);
} catch (err) {
  console.error("FAILED", err);
} finally {
  await engine.stop();
  console.log("stopped");
  process.exit(0);
}
