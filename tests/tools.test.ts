import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCampaign, loadCampaign, type CampaignStore } from "../src/campaign/store.js";
import { DM_TOOLS, OWNER_TOOLS, gameTools } from "../src/tools/game.js";
import { mulberry32 } from "../src/rules/dice.js";
import type { CharacterSheet } from "../src/rules/schema.js";
import type { CampaignState } from "../src/campaign/types.js";
import { makeFighter, makeWizard } from "./fixtures.js";

type AnyTool = { name: string; description: string; inputSchema: Record<string, unknown>; handler: (args: any, extra: unknown) => Promise<{ content: { type: string; text?: string }[]; isError?: boolean }> };

let root: string;
let store: CampaignStore;
let tools: Record<string, AnyTool>;
let sheetEvents: CharacterSheet[];
let stateEvents: CampaignState[];

const faceRng = (die: number, ...faces: number[]) => {
  let i = 0;
  return () => (faces[i++ % faces.length] - 0.5) / die;
};

async function call(name: string, args: Record<string, unknown> = {}) {
  const t = tools[name];
  if (!t) throw new Error(`no tool ${name}`);
  const r = await t.handler(args, {});
  return { text: r.content.map((c) => c.text ?? "").join("\n"), isError: r.isError === true };
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "dnd-tools-"));
  const c = await createCampaign({ name: "Tools Test", mode: "agent-dm" }, root);
  store = await loadCampaign(c.slug, root);
  await store.saveCharacter(makeFighter());
  await store.saveCharacter(makeWizard());
  sheetEvents = [];
  stateEvents = [];
  const defs = gameTools(store, {
    rng: mulberry32(1),
    onSheetChange: (s) => sheetEvents.push(s),
    onStateChange: (s) => stateEvents.push(s),
  }) as unknown as AnyTool[];
  tools = Object.fromEntries(defs.map((d) => [d.name, d]));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("tool definitions", () => {
  it("exposes every tool from the architecture table (minus srd/chargen) with handlers", () => {
    const expected = [
      "roll_dice", "get_character", "update_character", "adjust_hp", "spend_resource", "set_conditions", "rest",
      "read_journal", "append_journal", "read_log", "get_state", "update_state", "roll_initiative",
      "read_dm_notes", "write_dm_notes", "read_world", "write_world", "level_up",
    ];
    for (const n of expected) {
      expect(tools[n], n).toBeDefined();
      expect(typeof tools[n].handler).toBe("function");
      expect(tools[n].description.length).toBeGreaterThan(30);
    }
    for (const n of OWNER_TOOLS) expect(tools[n], n).toBeDefined();
    for (const n of DM_TOOLS) expect(tools[n], n).toBeDefined();
    expect(OWNER_TOOLS).toContain("adjust_hp");
    expect(DM_TOOLS).toContain("write_world");
    expect(DM_TOOLS).not.toContain("get_character");
  });
});

describe("roll_dice", () => {
  it("returns formatRoll output and natural for d20s", async () => {
    const defs = gameTools(store, { rng: faceRng(20, 17, 3) }) as unknown as AnyTool[];
    const rollDice = defs.find((d) => d.name === "roll_dice")!;
    const r = await rollDice.handler({ expr: "1d20+4", advantage: true, reason: "Attack" }, {});
    expect(r.content[0].text).toBe("Attack: 1d20+4 (adv): [17, (3)]+4 = 21 (natural 17)");
    const bad = await rollDice.handler({ expr: "nope" }, {});
    expect(bad.isError).toBe(true);
  });
});

describe("character tools", () => {
  it("get_character renders full and public views", async () => {
    const full = await call("get_character", { character_id: "brom" });
    expect(full.text).toContain("# Brom (brom)");
    expect(full.text).toContain("AC 18");
    const missing = await call("get_character", { character_id: "nobody" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/No character/);
  });
  it("update_character applies a merge patch and fires onSheetChange", async () => {
    const r = await call("update_character", { character_id: "brom", patch: { coins: { gp: 10 }, notes: "hi" } });
    expect(r.isError).toBe(false);
    expect((await store.getCharacter("brom")).coins.gp).toBe(10);
    expect(sheetEvents.at(-1)?.notes).toBe("hi");
    const bad = await call("update_character", { character_id: "brom", patch: { hp: { max: -3 } } });
    expect(bad.isError).toBe(true);
  });
  it("adjust_hp handles damage, temp, heal, and flags", async () => {
    let r = await call("adjust_hp", { character_id: "brom", kind: "temp", amount: 5 });
    expect(r.text).toContain("+5 temp");
    r = await call("adjust_hp", { character_id: "brom", kind: "damage", amount: 14, damage_type: "fire", resistance: true });
    expect(r.text).toContain("14 -> 7");
    expect(r.text).toContain("HP 10/12");
    r = await call("adjust_hp", { character_id: "brom", kind: "damage", amount: 10 });
    expect(r.text).toContain("Unconscious");
    expect((await store.getCharacter("brom")).conditions).toContain("unconscious");
    r = await call("adjust_hp", { character_id: "brom", kind: "heal", amount: 4 });
    expect(r.text).toContain("HP 4/12");
    expect((await store.getCharacter("brom")).conditions).not.toContain("unconscious");
    expect(sheetEvents.length).toBe(4);
  });
  it("spend_resource spends and restores slots, features, hit dice, items", async () => {
    let r = await call("spend_resource", { character_id: "elandra", kind: "slot", level: 3 });
    expect(r.text).toContain("L3 1/2");
    r = await call("spend_resource", { character_id: "elandra", kind: "slot", level: 3 });
    r = await call("spend_resource", { character_id: "elandra", kind: "slot", level: 3 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("No level 3 slots remaining");
    r = await call("spend_resource", { character_id: "elandra", kind: "slot", level: 3, restore: true, count: 2 });
    expect(r.text).toContain("L3 2/2");
    r = await call("spend_resource", { character_id: "brom", kind: "feature", name: "second wind" });
    expect(r.text).toContain("Second Wind: 1/2");
    r = await call("spend_resource", { character_id: "brom", kind: "hit_die" });
    expect(r.text).toContain("0/1 d10");
    await store.patchCharacter("brom", { equipment: [{ name: "Potion of Healing", quantity: 2 }] });
    r = await call("spend_resource", { character_id: "brom", kind: "item", name: "potion" });
    expect(r.text).toContain("1 remaining");
    r = await call("spend_resource", { character_id: "brom", kind: "item", name: "potion" });
    expect((await store.getCharacter("brom")).equipment).toEqual([]);
  });
  it("set_conditions adds/removes with glossary text and exhaustion", async () => {
    let r = await call("set_conditions", { character_id: "brom", add: ["Prone", "poisoned"], exhaustion: 1 });
    expect(r.text).toContain("conditions: poisoned, prone");
    expect(r.text).toContain("- prone:");
    expect(r.text).toContain("exhaustion 1");
    r = await call("set_conditions", { character_id: "brom", remove: ["prone"] });
    expect(r.text).toContain("conditions: poisoned;");
    r = await call("set_conditions", { character_id: "brom", add: ["sleepy"] });
    expect(r.isError).toBe(true);
  });
  it("rest handles one character or the whole party", async () => {
    await call("adjust_hp", { character_id: "brom", kind: "damage", amount: 6 });
    await call("adjust_hp", { character_id: "elandra", kind: "damage", amount: 6 });
    let r = await call("rest", { character_id: "brom", kind: "short", hit_dice_to_spend: 1 });
    expect(r.text).toContain("Short Rest");
    expect(r.text).toContain("spends 1 hit dice");
    r = await call("rest", { kind: "long" });
    expect(r.text.split("\n")).toHaveLength(2);
    expect((await store.getCharacter("elandra")).hp.current).toBe(32);
    expect((await store.getCharacter("brom")).hitDice[0].used).toBe(0);
  });
  it("journal tools", async () => {
    let r = await call("read_journal", { character_id: "brom" });
    expect(r.text).toContain("empty");
    await call("append_journal", { character_id: "brom", text: "I hate marshes." });
    r = await call("read_journal", { character_id: "brom" });
    expect(r.text).toContain("I hate marshes.");
  });
  it("level_up applies advancement", async () => {
    const r = await call("level_up", { character_id: "brom", class: "fighter", hp_roll: 7 });
    expect(r.text).toContain("fighter 2");
    expect((await store.getCharacter("brom")).hp.max).toBe(12 + 7 + 2);
  });
});

describe("state tools", () => {
  it("roll_initiative sorts, stores, and update_state advances turns", async () => {
    const r = await call("roll_initiative", {
      combatants: [
        { id: "brom", name: "Brom", bonus: 4, kind: "pc" },
        { id: "goblin-1", name: "Goblin", bonus: 2, kind: "npc", hp: 7, maxHp: 7 },
        { id: "elandra", name: "Elandra", bonus: 2, kind: "pc" },
      ],
    });
    expect(r.isError).toBe(false);
    const state = await store.getState();
    expect(state.inCombat).toBe(true);
    expect(state.round).toBe(1);
    expect(state.initiative).toHaveLength(3);
    const inits = state.initiative.map((e) => e.initiative);
    expect([...inits].sort((a, b) => b - a)).toEqual(inits);
    expect(stateEvents.length).toBe(1);

    await call("update_state", { next_turn: true });
    await call("update_state", { next_turn: true });
    let s = await store.getState();
    expect(s.activeIndex).toBe(2);
    expect(s.round).toBe(1);
    await call("update_state", { next_turn: true });
    s = await store.getState();
    expect(s.activeIndex).toBe(0);
    expect(s.round).toBe(2);
    const shown = await call("get_state");
    expect(shown.text).toContain("round 2");
    await call("update_state", { end_combat: true, scene: "Aftermath", in_game_time: "Day 1, noon" });
    s = await store.getState();
    expect(s.inCombat).toBe(false);
    expect(s.initiative).toEqual([]);
    expect(s.scene).toBe("Aftermath");
    const bad = await call("update_state", { next_turn: true });
    expect(bad.isError).toBe(true);
  });
  it("dm notes and world tools", async () => {
    await call("write_dm_notes", { kind: "secrets", text: "The mayor lies." });
    expect((await call("read_dm_notes", { kind: "secrets" })).text).toContain("The mayor lies.");
    await call("write_dm_notes", { kind: "secrets", text: "Fresh", append: false });
    expect((await call("read_dm_notes", { kind: "secrets" })).text).toBe("Fresh");
    await call("write_world", { text: "# World" });
    await call("write_world", { text: "More", append: true });
    expect((await call("read_world")).text).toBe("# World\n\nMore");
  });
  it("read_log returns recent entries", async () => {
    await store.appendLog({ from: "dm", text: "Hello" });
    await store.appendLog({ from: "brom", text: "Hi" });
    const r = await call("read_log", { n: 1 });
    expect(r.text).toBe("**brom**: Hi");
  });
});

import { describe as d3, it as i3, expect as e3 } from "vitest";
import { createCampaign as cc3, loadCampaign as lc3 } from "../src/campaign/store.js";
import { gameTools as gt3 } from "../src/tools/game.js";
import { mkdtempSync as mk3 } from "node:fs";
import { tmpdir as td3 } from "node:os";
import { join as j3 } from "node:path";
import { CharacterSheet as CS3 } from "../src/rules/schema.js";

d3("append_soul", () => {
  i3("appends a dated entry under Since then without touching the core", async () => {
    const root = mk3(j3(td3(), "dnd-soul-tool-"));
    const c = await cc3({ name: "Souls", mode: "human-dm" }, root);
    const store = await lc3(c.slug, root);
    const sheet = CS3.parse({
      id: "tam", name: "Tam", controller: "agent", species: "human", background: "soldier",
      classes: [{ class: "fighter", level: 1 }], abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 8 },
      proficiencies: {}, hp: { max: 12, current: 12 },
    });
    await store.saveCharacter(sheet);
    await store.writeSoul("tam", "# Tam\n\n## Who I am\nA soldier.\n\n## Since then\n");
    const tools = gt3(store, {});
    const append = tools.find((t) => t.name === "append_soul")!;
    await (append as any).handler({ character_id: "tam", text: "I trust Bram now." }, {});
    await (append as any).handler({ character_id: "tam", text: "I do not trust Ada." }, {});
    const soul = await store.readSoul("tam");
    e3(soul.startsWith("# Tam\n\n## Who I am\nA soldier.\n\n## Since then")).toBe(true);
    e3(soul).toMatch(/- Session 1: I trust Bram now\.\n\n- Session 1: I do not trust Ada\./);
  });
});
