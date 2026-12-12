/**
 * The game engine: one Claude Agent SDK session per campaign. The main agent is
 * the coordinator; the DM, each agent-controlled character, and the scribe are
 * subagents the coordinator spawns and keeps talking to with SendMessage.
 */
import {
  query,
  createSdkMcpServer,
  type AgentDefinition,
  type HookCallback,
  type Options,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
  type PreToolUseHookInput,
  type SubagentStartHookInput,
} from "@anthropic-ai/claude-agent-sdk";
import { loadCampaign, type CampaignStore } from "../campaign/store.js";
import { loadSrd } from "../srd/index.js";
import { derive, renderSheet, renderSheetPublic } from "../rules/derive.js";
import { gameTools, OWNER_TOOLS, DM_TOOLS } from "../tools/game.js";
import { srdTools } from "../tools/srd.js";
import { chargenTools } from "../tools/chargen.js";
import { buildCoordinatorPrompt, buildDmPrompt, buildPlayerPrompt, buildScribePrompt, buildWorldbuilderPrompt } from "../agents/prompts/index.js";
import type { CharacterSheet } from "../rules/schema.js";
import type { CampaignState } from "../campaign/types.js";
import type { GameEngine, GameEvent, RosterEntry, Seat, Snapshot, ClientCommand, LogLine, TableLine } from "./types.js";
import { parseScript, splitNpcSpeech, classifySeatReply, lineKey } from "./script.js";

const SRD_TOOLS = ["mcp__dnd__srd_search", "mcp__dnd__srd_get", "mcp__dnd__srd_rule", "mcp__dnd__srd_class_spells"];
const PLAYER_TOOLS = [
  "mcp__dnd__roll_dice", "mcp__dnd__get_character", "mcp__dnd__update_character", "mcp__dnd__adjust_hp",
  "mcp__dnd__spend_resource", "mcp__dnd__set_conditions", "mcp__dnd__rest", "mcp__dnd__read_journal",
  "mcp__dnd__append_journal", "mcp__dnd__read_log", "mcp__dnd__read_soul", "mcp__dnd__append_soul", ...SRD_TOOLS,
];
const DM_AGENT_TOOLS = [
  "mcp__dnd__roll_dice", "mcp__dnd__get_character", "mcp__dnd__update_character", "mcp__dnd__adjust_hp",
  "mcp__dnd__spend_resource", "mcp__dnd__set_conditions", "mcp__dnd__rest", "mcp__dnd__read_log",
  "mcp__dnd__get_state", "mcp__dnd__update_state", "mcp__dnd__roll_initiative", "mcp__dnd__read_dm_notes",
  "mcp__dnd__write_dm_notes", "mcp__dnd__level_up", "mcp__dnd__generate_character", "mcp__dnd__generate_npc",
  "mcp__dnd__read_world", "mcp__dnd__write_world", "mcp__dnd__read_soul", ...SRD_TOOLS,
];
const WORLDBUILDER_TOOLS = [
  "mcp__dnd__read_world", "mcp__dnd__write_world", "mcp__dnd__read_dm_notes", "mcp__dnd__write_dm_notes",
  "mcp__dnd__generate_npc", "mcp__dnd__get_character", ...SRD_TOOLS,
];
const SCRIBE_TOOLS = ["mcp__dnd__get_character", "mcp__dnd__update_character", "mcp__dnd__generate_character", "mcp__dnd__read_world", "mcp__dnd__read_soul", "mcp__dnd__write_soul", ...SRD_TOOLS];
const COORDINATOR_TOOLS = [
  "mcp__dnd__get_state", "mcp__dnd__update_state", "mcp__dnd__read_log", "mcp__dnd__get_character", "mcp__dnd__beat_order",
  "mcp__dnd__generate_character", "mcp__dnd__read_world", ...SRD_TOOLS,
];

export interface EngineOptions {
  campaignsRoot?: string;
  apiKey?: string;
  /** Extra text sent as the first message of a brand new campaign */
  kickoff?: string;
  log?: (line: string) => void;
}

class AsyncQueue<T> {
  private items: T[] = [];
  private waiters: ((v: IteratorResult<T>) => void)[] = [];
  private closed = false;
  push(item: T) {
    const w = this.waiters.shift();
    if (w) w({ value: item, done: false });
    else this.items.push(item);
  }
  close() {
    this.closed = true;
    for (const w of this.waiters.splice(0)) w({ value: undefined as never, done: true });
  }
  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        if (this.items.length) return Promise.resolve({ value: this.items.shift() as T, done: false });
        if (this.closed) return Promise.resolve({ value: undefined as never, done: true });
        return new Promise((resolve) => this.waiters.push(resolve));
      },
    };
  }
}

export async function createEngine(slug: string, opts: EngineOptions = {}): Promise<GameEngine> {
  const log = opts.log ?? ((l: string) => console.log(`[engine:${slug}] ${l}`));
  const store: CampaignStore = await loadCampaign(slug, opts.campaignsRoot);
  const srd = loadSrd();
  const campaign = store.campaign;

  const listeners = new Set<(e: GameEvent) => void>();
  const lastStatus = new Map<Seat, string>();
  const emit = (e: GameEvent) => {
    if (e.type === "status") {
      const key = `${e.state}:${e.detail ?? ""}`;
      if (lastStatus.get(e.from) === key) return;
      lastStatus.set(e.from, key);
    }
    for (const l of listeners) l(e);
  };

  let sheets: CharacterSheet[] = await store.listCharacters();
  let state: CampaignState = await store.getState();
  const recentLog: LogLine[] = await store.readLog(200);
  const lines: TableLine[] = [];

  const humanSeat: Seat = campaign.mode === "human-dm" ? "dm" : (campaign.humanCharacterId ?? "human");

  function roster(): RosterEntry[] {
    const r: RosterEntry[] = [{ id: "coordinator", name: "Table", role: "coordinator", controller: "agent" }];
    r.push({ id: "dm", name: "Dungeon Master", role: "dm", controller: campaign.mode === "human-dm" ? "human" : "agent" });
    for (const s of sheets) r.push({ id: s.id, name: s.name, role: "player", controller: s.controller });
    r.push({ id: "worldbuilder", name: "Worldbuilder", role: "helper", controller: "agent" });
    r.push({ id: "scribe", name: "Scribe", role: "helper", controller: "agent" });
    return r;
  }

  function humanLineFromLog(l: LogLine): TableLine {
    const m = /^\[to: ([^\]]+)\]\s*/.exec(l.text);
    const targets = m ? m[1].split(",").map((t) => t.trim()).filter((t) => t && t !== "table") : [];
    return {
      speaker: humanSeat, speakerName: humanName(), text: m ? l.text.slice(m[0].length) : l.text, ts: l.ts,
      private: targets.length > 0, to: targets[0],
    };
  }
  /** A human DM's narration can voice NPCs with a bold label, like the agent DM's. */
  function humanLines(line: TableLine): TableLine[] {
    return humanSeat === "dm" && !line.private ? splitNpcSpeech(line, roster()) : [line];
  }
  function resolveSeat(name: string): Seat | undefined {
    const n = name.toLowerCase();
    if (n === "dm" || n === "gm") return "dm";
    if (n === "table" || n === "all") return "table";
    for (const r of roster()) {
      if (r.role !== "player" || r.id === humanSeat) continue;
      const first = r.name.toLowerCase().split(/\s+/)[0];
      if (r.id === n || r.name.toLowerCase() === n || first === n) return r.id;
    }
    return undefined;
  }
  function humanName(): string {
    return humanSeat === "dm" ? "DM" : (sheets.find((s) => s.id === humanSeat)?.name ?? "You");
  }
  /**
   * Keys of recently shown lines, so a line is not shown twice: a seat's live
   * reply and the coordinator's later copy, the human's own words re-posted by
   * the coordinator, or the coordinator repeating itself across turns. Short
   * lines ("Yes.") are allowed to repeat.
   */
  const shownKeys: string[] = [];
  /** The coordinator's own voice is for table management only; waiting notices are noise the interface already covers. */
  const WAITING_NOTICE = /\b(waiting (on|for)|as soon as|will (go|show|appear|post)|sent .{0,80}\bto the dm|has(n't| not) (replied|answered|come back)|hasn't come back|still waiting|your (question|message|words) (is|are) with)\b/i;
  function pushLines(ls: TableLine[]) {
    for (const l of ls) {
      if (l.speaker === "table" && WAITING_NOTICE.test(l.text)) continue;
      const key = lineKey(l.speaker, l.text);
      const dedupable = !l.private && l.text.replace(/[^a-z0-9]/gi, "").length >= 15;
      if (dedupable && shownKeys.includes(key)) continue;
      if (dedupable) { shownKeys.push(key); if (shownKeys.length > 80) shownKeys.shift(); }
      lines.push(l);
      emit({ type: "line", line: l });
    }
    if (lines.length > 500) lines.splice(0, lines.length - 500);
  }
  /** Seats whose next reply is a private draft (the coordinator asked for one) or a private note reply. */
  const expectDraft = new Set<Seat>();
  const expectPrivate = new Set<Seat>();
  function isSeat(id: Seat): boolean {
    return id === "dm" || sheets.some((c) => c.id === id && c.controller === "agent");
  }
  /** A seat replied: post it to the table now unless it is a draft, OOC, or private. */
  function relaySeatReply(seat: Seat, raw: string, ts: number) {
    const { kind, text } = classifySeatReply(raw);
    if (kind === "empty") return;
    if (kind === "draft" || expectDraft.has(seat)) { expectDraft.delete(seat); return; }
    const name = seat === "dm" ? "DM" : (sheets.find((c) => c.id === seat)?.name ?? seat);
    if (kind === "ooc" || kind === "private" || expectPrivate.has(seat)) {
      expectPrivate.delete(seat);
      pushLines([{ speaker: seat, speakerName: name, text, ts, private: true, to: humanSeat, live: true }]);
      return;
    }
    const base: TableLine = { speaker: seat, speakerName: name, text, ts, private: false, live: true };
    pushLines(seat === "dm" ? splitNpcSpeech(base, roster()).map((l) => ({ ...l, live: true })) : [base]);
  }
  // Rebuild the gameplay feed from the transcript so a reload shows history.
  for (const l of recentLog) {
    if (l.from === "coordinator") lines.push(...parseScript(l.text, roster(), l.ts, humanSeat));
    else lines.push(...humanLines(humanLineFromLog(l)));
  }

  function publicSheets(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const s of sheets) out[s.id] = renderSheetPublic(s, derive(s));
    return out;
  }

  // ---- tool server -------------------------------------------------------
  /** Sheets sent to the browser carry a `derived` block so the viewer can show AC, initiative and the like. */
  const withDerived = (sheet: CharacterSheet): CharacterSheet => {
    try { return { ...sheet, derived: derive(sheet) } as CharacterSheet; } catch { return sheet; }
  };
  const onSheetChange = (sheet: CharacterSheet) => {
    sheets = sheets.map((s) => (s.id === sheet.id ? sheet : s));
    if (!sheets.some((s) => s.id === sheet.id)) sheets.push(sheet);
    emit({ type: "sheet", sheet: withDerived(sheet) });
  };
  const onStateChange = (s: CampaignState) => { state = s; emit({ type: "state", state: s }); };
  const server = createSdkMcpServer({
    name: "dnd",
    version: "0.1.0",
    tools: [
      ...gameTools(store, { onSheetChange, onStateChange }),
      ...srdTools(srd),
      ...chargenTools(srd, store, { onSheetChange }),
    ],
  });

  // ---- agent roster ------------------------------------------------------
  async function buildAgents(): Promise<Record<string, AgentDefinition>> {
    const agents: Record<string, AgentDefinition> = {};
    const r = roster();
    const sheetsPublic = publicSheets();
    const world = await store.readWorld();
    if (campaign.mode === "agent-dm") {
      agents.dm = {
        description: "The Dungeon Master. Narrates the world, runs NPCs and monsters, adjudicates rules.",
        prompt: buildDmPrompt({
          campaign, roster: r, world,
          notes: await store.readDmNotes("notes"),
          secrets: await store.readDmNotes("secrets"),
          npcs: await store.readDmNotes("npcs"),
          sheetsPublic, humanCharacterId: campaign.humanCharacterId,
        }),
        tools: DM_AGENT_TOOLS,
        model: campaign.models.dm,
        omitClaudeMd: true,
        maxTurns: 40,
      };
    }
    for (const sheet of sheets) {
      if (sheet.controller !== "agent") continue;
      const d = derive(sheet);
      agents[sheet.id] = {
        description: `${sheet.name}, a player character (${sheet.species} ${sheet.classes.map((c) => c.class).join("/")}). Played in character.`,
        prompt: buildPlayerPrompt({
          campaign, sheet, sheetMarkdown: renderSheet(sheet, d), roster: r, partyPublic: sheetsPublic,
          journal: await store.readJournal(sheet.id), soul: await store.readSoul(sheet.id),
          humanCharacterId: campaign.humanCharacterId, mode: campaign.mode,
        }),
        tools: PLAYER_TOOLS,
        model: sheet.model ?? campaign.models.player,
        omitClaudeMd: true,
        maxTurns: 20,
      };
    }
    agents.worldbuilder = {
      description: "Builds a new campaign from the human's idea: world, arc, secrets and NPC roster. Spawn once for a new campaign.",
      prompt: buildWorldbuilderPrompt({ campaign, prompt: campaign.premise || undefined, party: sheetsPublic }),
      tools: WORLDBUILDER_TOOLS,
      model: campaign.models.dm,
      omitClaudeMd: true,
      maxTurns: 30,
    };
    agents.scribe = {
      description: "Writes personality, backstory, secrets and voice for a freshly generated character sheet.",
      prompt: buildScribePrompt({ campaign, world }),
      tools: SCRIBE_TOOLS,
      model: campaign.models.scribe,
      omitClaudeMd: true,
      maxTurns: 12,
    };
    return agents;
  }

  // ---- hooks ------------------------------------------------------------
  const seatByAgentId = new Map<string, Seat>();
  for (const [seat, id] of Object.entries(state.agentIds ?? {})) seatByAgentId.set(id, seat);

  const ownership: HookCallback = async (input) => {
    const pre = input as PreToolUseHookInput;
    const name = pre.tool_name.replace(/^mcp__dnd__/, "");
    const agentType = pre.agent_type ?? "coordinator";
    const args = (pre.tool_input ?? {}) as Record<string, unknown>;
    const deny = (why: string) => ({
      hookSpecificOutput: { hookEventName: "PreToolUse" as const, permissionDecision: "deny" as const, permissionDecisionReason: why },
    });
    if (["dm", "coordinator", "scribe", "worldbuilder"].includes(agentType)) return {};
    if (DM_TOOLS.includes(name)) return deny(`${name} is a DM tool.`);
    if (OWNER_TOOLS.includes(name) && typeof args.character_id === "string" && args.character_id !== agentType) {
      return deny(`You may only use ${name} on your own character (${agentType}).`);
    }
    return {};
  };

  const onSubagentStart: HookCallback = async (input) => {
    const s = input as SubagentStartHookInput;
    seatByAgentId.set(s.agent_id, s.agent_type);
    if (s.agent_type === "dm" || sheets.some((c) => c.id === s.agent_type)) {
      const ids = { ...(state.agentIds ?? {}), [s.agent_type]: s.agent_id };
      state = await store.saveState({ agentIds: ids });
      emit({ type: "state", state });
    }
    emit({ type: "status", from: s.agent_type, state: "thinking" });
    // Fresh context for a seat that was just (re)spawned: current sheet, journal and transcript tail.
    const sheet = sheets.find((c) => c.id === s.agent_type);
    const tail = (await store.readLog(60)).map((l) => `${l.from}: ${l.text}`).join("\n");
    const parts: string[] = [];
    if (sheet) {
      const soul = await store.readSoul(sheet.id);
      if (soul.trim()) parts.push(`## Your soul file (who you are)\n${soul}`);
      parts.push(`## Your current sheet\n${renderSheet(sheet, derive(sheet))}`);
      parts.push(`## Your journal\n${await store.readJournal(sheet.id)}`);
    }
    if (s.agent_type === "dm") {
      parts.push(`## Campaign state\n${JSON.stringify(state, null, 2)}`);
    }
    if (tail) parts.push(`## Recent transcript\n${tail}`);
    return parts.length
      ? { hookSpecificOutput: { hookEventName: "SubagentStart" as const, additionalContext: parts.join("\n\n") } }
      : {};
  };

  // The worldbuilder writing the world or DM notes means the campaign is built.
  const onWorldWritten: HookCallback = async (input) => {
    const post = input as { agent_type?: string; tool_name: string };
    if (post.agent_type === "worldbuilder" && !campaign.worldReady) {
      await store.saveCampaign({ worldReady: true });
      campaign.worldReady = true;
    }
    return {};
  };

  const onSubagentStop: HookCallback = async (input) => {
    const s = input as { agent_type: string };
    emit({ type: "status", from: s.agent_type, state: "idle" });
    return {};
  };

  // ---- session -----------------------------------------------------------
  const inbox = new AsyncQueue<SDKUserMessage>();
  let q: Query | null = null;
  let running: Promise<void> | null = null;
  let sessionId: string | undefined = state.coordinatorSessionId;
  const streamBuf = new Map<Seat, string>();

  const seatOf = (m: { parent_tool_use_id: string | null; agent_id?: string }): Seat => {
    if (!m.parent_tool_use_id) return "coordinator";
    if (m.agent_id && seatByAgentId.has(m.agent_id)) return seatByAgentId.get(m.agent_id)!;
    return m.agent_id ?? "unknown";
  };

  async function handle(m: SDKMessage) {
    switch (m.type) {
      case "system":
        if (m.subtype === "init") {
          if (m.session_id !== sessionId) {
            sessionId = m.session_id;
            state = await store.saveState({ coordinatorSessionId: sessionId });
          }
        }
        return;
      case "stream_event": {
        const ev = m.event as { type: string; delta?: { type: string; text?: string } };
        if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
          emit({ type: "stream", from: "coordinator", delta: ev.delta.text });
          emit({ type: "status", from: "coordinator", state: "thinking" });
        }
        return;
      }
      case "assistant": {
        const from = seatOf(m as { parent_tool_use_id: string | null; agent_id?: string });
        for (const block of m.message.content) {
          if (block.type === "text" && block.text.trim()) {
            const ts = Date.now();
            emit({ type: "message", from, text: block.text, ts, kind: "text" });
            if (from === "coordinator") {
              await store.appendLog({ from, text: block.text, ts });
              recentLog.push({ from, text: block.text, ts });
              pushLines(parseScript(block.text, roster(), ts, humanSeat));
            } else if (isSeat(from)) {
              relaySeatReply(from, block.text, ts);
            }
          } else if (block.type === "tool_use") {
            const name = block.name.replace(/^mcp__dnd__/, "");
            emit({ type: "status", from, state: "tool", detail: name });
            if (from === "coordinator" && (block.name === "Agent" || block.name === "SendMessage")) {
              const input = block.input as { subagent_type?: string; to?: string; recipient?: string; prompt?: string; message?: string; content?: string };
              const target = input.subagent_type ?? seatByAgentId.get(input.to ?? input.recipient ?? "") ?? input.to ?? "?";
              emit({ type: "status", from: target, state: "thinking" });
              const sent = input.prompt ?? input.message ?? input.content ?? "";
              if (isSeat(target)) {
                if (/\bdraft\b/i.test(sent) && !/\bfinal\b/i.test(sent)) expectDraft.add(target);
                if (/out of character|\(privately\)|private note|privately/i.test(sent)) expectPrivate.add(target);
              }
            }
          }
        }
        return;
      }
      case "result": {
        for (const r of roster()) emit({ type: "status", from: r.id, state: "idle" });
        if (m.subtype === "success") {
          emit({ type: "turn_end", costUsd: m.total_cost_usd });
        } else {
          emit({ type: "error", message: `${m.subtype}: ${(m as { errors?: string[] }).errors?.join("; ") ?? ""}` });
          emit({ type: "turn_end", costUsd: m.total_cost_usd });
        }
        return;
      }
      default:
        return;
    }
  }

  async function run() {
    const agents = await buildAgents();
    const r = roster();
    const options: Options = {
      cwd: store.dir,
      systemPrompt: { type: "custom", prompt: buildCoordinatorPrompt({ campaign, roster: r, humanSeat, sheetsPublic: publicSheets() }) },
      model: campaign.models.coordinator,
      agents,
      mcpServers: { dnd: server },
      tools: ["Agent", "SendMessage", "ListAgents"],
      allowedTools: ["Agent", "SendMessage", "ListAgents", ...COORDINATOR_TOOLS, ...DM_AGENT_TOOLS, ...PLAYER_TOOLS, ...SCRIBE_TOOLS, ...WORLDBUILDER_TOOLS],
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      settingSources: [],
      includePartialMessages: true,
      forwardSubagentText: true,
      maxTurns: 200,
      hooks: {
        PreToolUse: [{ matcher: "^mcp__dnd__", hooks: [ownership] }],
        PostToolUse: [{ matcher: "^mcp__dnd__(write_world|write_dm_notes)$", hooks: [onWorldWritten] }],
        SubagentStart: [{ hooks: [onSubagentStart] }],
        SubagentStop: [{ hooks: [onSubagentStop] }],
      },
      env: { ...process.env, ...(opts.apiKey ? { ANTHROPIC_API_KEY: opts.apiKey } : {}) },
      stderr: (d) => log(`stderr: ${d.trimEnd()}`),
    };
    if (sessionId) options.resume = sessionId;
    q = query({ prompt: inbox, options });
    try {
      for await (const m of q) await handle(m);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log(`session error: ${message}`);
      emit({ type: "error", message });
      // A resume of a missing session is the common failure; start fresh next time.
      if (sessionId && /session|resume/i.test(message)) {
        sessionId = undefined;
        state = await store.saveState({ coordinatorSessionId: undefined });
      }
    } finally {
      q = null;
    }
  }

  const soulPresent = new Set<string>();
  for (const s of sheets) if ((await store.readSoul(s.id)).trim()) soulPresent.add(s.id);

  function kickoffText(): string | null {
    const fresh = recentLog.length === 0 && Object.keys(state.agentIds ?? {}).length === 0;
    if (!fresh) return null;
    const needScribe = sheets.filter((s) => !s.personality.backstory || !soulPresent.has(s.id)).map((s) => s.name);
    const needWorld = !campaign.worldReady;
    return [
      "[to: table]",
      opts.kickoff ?? "This is the first session of a new campaign.",
      needWorld
        ? (campaign.premise
          ? "The campaign has not been built yet. Spawn the worldbuilder first (wait for it); it has the human's campaign idea. Post its pitch to the table."
          : "The campaign has not been built yet and the human gave no idea for it. Spawn the worldbuilder first (wait for it) and let it invent one. Post its pitch to the table.")
        : "The world and DM notes are already written.",
      needScribe.length
        ? `These characters have mechanical sheets but no written personality or soul file yet: ${needScribe.join(", ")}. Spawn the scribe for each one (in parallel), giving it the character id, the sheet, the names of the other party members, and any wishes the human gave; then post each character's introduction to the table.`
        : "",
      campaign.mode === "agent-dm"
        ? "Then spawn the DM and have it open the first scene. Stop after the DM's opening when the human player should act."
        : "Then spawn every player seat and have each introduce their character in one short paragraph. Return the script and wait for the DM (the human).",
    ].filter(Boolean).join("\n");
  }

  const engine: GameEngine = {
    async start() {
      if (running) return;
      running = run();
      const kick = kickoffText();
      if (kick) {
        const ts = Date.now();
        emit({ type: "message", from: "human", text: "(new campaign setup)", ts, kind: "system" });
        inbox.push({ type: "user", message: { role: "user", content: kick }, parent_tool_use_id: null });
      }
    },
    async stop() {
      inbox.close();
      q?.close();
      await running?.catch(() => undefined);
      running = null;
    },
    send(cmd: Extract<ClientCommand, { type: "say" }>) {
      // Table commands: "/respawn dm" or "/respawn <character id>" forgets a seat's agent so the
      // coordinator spawns it fresh (with the current prompt) and it catches up from the files.
      const pause = /^\s*\/(pause|resume)\s*$/i.exec(cmd.text);
      if (pause) {
        const paused = pause[1].toLowerCase() === "pause";
        const ts = Date.now();
        pushLines([{ speaker: "table", speakerName: "Table", text: paused ? "(paused: the table waits until you type /resume)" : "(resumed)", ts, private: false }]);
        inbox.push({ type: "user", message: { role: "user", content: paused
          ? "[to: table]\n[system] The human paused the game. Start nothing and finish nothing at the table until a resume message arrives; answer only private notes. Do not reply to this message."
          : "[to: table]\n[system] The human resumed the game. Continue from where the table stopped. Do not reply to this message unless there is something to post." }, parent_tool_use_id: null });
        return;
      }
      const slash = /^\s*\/respawn\s+(\S+)\s*$/i.exec(cmd.text);
      if (slash) {
        const ids = { ...(state.agentIds ?? {}) };
        const seats = slash[1].toLowerCase() === "all" ? Object.keys(ids) : [resolveSeat(slash[1]) ?? slash[1]];
        for (const seat of seats) {
          delete ids[seat];
          for (const [id, s] of seatByAgentId) if (s === seat) seatByAgentId.delete(id);
        }
        void store.saveState({ agentIds: ids }).then((next) => { state = next; emit({ type: "state", state }); });
        const ts = Date.now();
        const list = seats.length ? seats.join(", ") : "(none)";
        emit({ type: "message", from: "coordinator", text: `Reset: ${list}. Each will be spawned fresh on its next turn.`, ts, kind: "system" });
        pushLines([{ speaker: "table", speakerName: "Table", text: `(seats reset: ${list}; they will be spawned fresh and catch up from their notes, soul files, journals and the transcript)`, ts, private: false }]);
        inbox.push({ type: "user", message: { role: "user", content: `[to: table]\n[system] These seats were reset by the human: ${list}. Their old agent ids are gone from state. Spawn each again with the Agent tool the next time it needs to act, and do not reply to this message.` }, parent_tool_use_id: null });
        return;
      }
      // Table is always the table. Private messages arrive with an explicit `to` from a seat's panel.
      const to = Array.isArray(cmd.to) ? cmd.to : cmd.to ? [cmd.to] : [];
      const header = to.length && !(to.length === 1 && to[0] === "table") ? `[to: ${to.join(", ")}]` : "[to: table]";
      const ts = Date.now();
      const label = humanSeat === "dm" ? "DM (human)" : (sheets.find((s) => s.id === humanSeat)?.name ?? "Human");
      const text = `${header}\n${cmd.text}`;
      emit({ type: "message", from: "human", text: cmd.text, ts, kind: "text" });
      void store.appendLog({ from: label, text: to.length ? `${header} ${cmd.text}` : cmd.text, ts });
      recentLog.push({ from: "human", text: cmd.text, ts });
      const targets = to.filter((t) => t !== "table");
      for (const t of targets) if (isSeat(t)) expectPrivate.add(t);
      pushLines(humanLines({ speaker: humanSeat, speakerName: humanName(), text: cmd.text, ts, private: targets.length > 0, to: targets[0] }));
      inbox.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null });
      emit({ type: "status", from: "coordinator", state: "thinking" });
    },
    async interrupt() {
      await q?.interrupt();
    },
    snapshot(): Snapshot {
      return { campaign, state, roster: roster(), sheets: sheets.map(withDerived), log: recentLog.slice(-200), lines: lines.slice(-500) };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  void streamBuf;
  return engine;
}
