/**
 * In-process MCP tools for the "dnd" server: dice, sheets, HP, resources,
 * rests, journals, transcript, campaign state, initiative, DM notes, world,
 * level-up. SRD lookup and character generation live in sibling modules.
 */
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { beatOrder, SITUATIONS } from "../engine/order.js";
import type { CampaignStore } from "../campaign/store.js";
import { InitiativeEntry, type CampaignState } from "../campaign/types.js";
import { Condition, type CharacterSheet } from "../rules/schema.js";
import { formatRoll, roll } from "../rules/dice.js";
import { derive, renderSheet, renderSheetPublic } from "../rules/derive.js";
import { addTempHp, applyDamage, conditionEffects, deathSave, heal } from "../rules/combat.js";
import {
  restoreFeature, restoreSlot, setConditions, setExhaustion, spendHitDie, spendSlot, useFeature, useItem,
} from "../rules/resources.js";
import { longRest, shortRest } from "../rules/rest.js";
import { applyLevelUp } from "../rules/leveling.js";
import { CLASS_HIT_DIE } from "../rules/tables.js";

export interface GameToolOptions {
  rng?: () => number;
  onSheetChange?: (sheet: CharacterSheet) => void;
  onStateChange?: (state: CampaignState) => void;
}

/** Tools whose character_id must match the calling player agent (DM and coordinator bypass). */
export const OWNER_TOOLS: string[] = [
  "update_character", "adjust_hp", "spend_resource", "set_conditions", "rest",
  "read_journal", "append_journal", "death_save", "level_up", "read_soul", "write_soul", "append_soul",
];

/** Tools only the DM (and coordinator) may use. */
export const DM_TOOLS: string[] = [
  "get_state", "update_state", "roll_initiative", "read_dm_notes", "write_dm_notes", "write_world", "level_up",
];

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };
const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (err: unknown): ToolResult => ({
  content: [{ type: "text", text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
  isError: true,
});

function hpLine(s: CharacterSheet): string {
  const temp = s.hp.temp ? ` (+${s.hp.temp} temp)` : "";
  const conds = s.conditions.length ? ` | conditions: ${s.conditions.join(", ")}` : "";
  const exh = s.exhaustion ? ` | exhaustion ${s.exhaustion}` : "";
  return `**${s.name}** HP ${s.hp.current}/${s.hp.max}${temp}${conds}${exh}`;
}

export function gameTools(store: CampaignStore, opts: GameToolOptions = {}): ReturnType<typeof tool>[] {
  const rng = opts.rng ?? Math.random;

  const save = async (sheet: CharacterSheet): Promise<CharacterSheet> => {
    const saved = await store.saveCharacter(sheet);
    opts.onSheetChange?.(saved);
    return saved;
  };
  const saveState = async (patch: Partial<CampaignState>): Promise<CampaignState> => {
    const state = await store.saveState(patch);
    opts.onStateChange?.(state);
    return state;
  };
  const guard = <A>(fn: (args: A) => Promise<ToolResult>) => async (args: A): Promise<ToolResult> => {
    try { return await fn(args); } catch (e) { return fail(e); }
  };

  const characterId = z.string().describe("Character id (the sheet's slug, e.g. \"mara\"). Players may only act on their own id.");

  const rollDice = tool(
    "roll_dice",
    "Roll dice for any check, attack, save, or damage. Use this for every roll instead of inventing numbers. expr accepts forms like \"1d20+5\", \"2d6+3\", \"4d6kh3\", \"8d6\". For d20 rolls set advantage/disadvantage (both cancel). Returns every die, the kept die, the total and, for a single d20, the natural roll (20 = critical hit, 1 = automatic miss).",
    {
      expr: z.string().describe("Dice expression, e.g. \"1d20+7\" or \"2d8+1d6+4\""),
      advantage: z.boolean().optional().describe("Roll the d20 twice and keep the higher"),
      disadvantage: z.boolean().optional().describe("Roll the d20 twice and keep the lower"),
      reason: z.string().optional().describe("What the roll is for, echoed back (e.g. \"Perception check\")"),
    },
    guard(async ({ expr, advantage, disadvantage, reason }) => {
      const r = roll(expr, { advantage, disadvantage, rng });
      let text = `${reason ? `${reason}: ` : ""}${formatRoll(r)}`;
      if (r.natural !== undefined) {
        text += ` (natural ${r.natural}${r.critical === "hit" ? ", CRITICAL HIT" : r.critical === "miss" ? ", automatic miss" : ""})`;
      }
      return ok(text);
    }),
    { alwaysLoad: true },
  );

  const getCharacter = tool(
    "get_character",
    "Read a character sheet rendered as markdown with all derived numbers (modifiers, AC, saves, skills, attacks, spell DC, slots, HP, conditions). Use view \"public\" for a character other than your own (omits secrets, goals, voice and notes).",
    {
      character_id: characterId,
      view: z.enum(["full", "public"]).optional().describe("\"full\" (default; own character or DM) or \"public\""),
    },
    guard(async ({ character_id, view }) => {
      const sheet = await store.getCharacter(character_id);
      const d = derive(sheet);
      return ok(view === "public" ? renderSheetPublic(sheet, d) : renderSheet(sheet, d));
    }),
    { alwaysLoad: true },
  );

  const updateCharacter = tool(
    "update_character",
    "Apply a JSON merge patch (RFC 7396) to a character sheet: nested objects merge, arrays are replaced wholesale, null deletes a key. Use for equipment, coins, prepared spells, notes, personality, features, acOverride and similar edits. Do NOT use it for HP, conditions, slots or feature uses; use adjust_hp, set_conditions, spend_resource and rest instead. The result is validated against the sheet schema.",
    {
      character_id: characterId,
      patch: z.record(z.string(), z.unknown()).describe("Merge patch, e.g. {\"coins\": {\"gp\": 25}} or {\"equipment\": [ ...full list... ]}"),
    },
    guard(async ({ character_id, patch }) => {
      const sheet = await store.patchCharacter(character_id, patch);
      opts.onSheetChange?.(sheet);
      const keys = Object.keys(patch).join(", ");
      return ok(`Updated ${sheet.name} (${keys}).\n${hpLine(sheet)}`);
    }),
    { alwaysLoad: true },
  );

  const adjustHp = tool(
    "adjust_hp",
    "Change a character's hit points with the 2024 rules applied. kind \"damage\": temp HP absorbs first, 0 HP causes Unconscious and resets death saves, massive damage kills, damage at 0 HP adds death save failures (two if critical). kind \"heal\": can't exceed max, waking at 1+ HP. kind \"temp\": grants temporary HP (keeps the higher amount, no stacking). Pass resistance/vulnerability/immunity flags for damage and they are applied in rules order.",
    {
      character_id: characterId,
      kind: z.enum(["damage", "heal", "temp"]).describe("What to apply"),
      amount: z.number().int().min(0).describe("Hit points (already rolled)"),
      damage_type: z.string().optional().describe("Damage type for damage, e.g. \"fire\""),
      critical: z.boolean().optional().describe("Damage came from a critical hit (matters only at 0 HP)"),
      resistance: z.boolean().optional().describe("Target has resistance to this damage (halved, round down)"),
      vulnerability: z.boolean().optional().describe("Target has vulnerability (doubled, applied after resistance)"),
      immunity: z.boolean().optional().describe("Target is immune (no damage)"),
    },
    guard(async ({ character_id, kind, amount, damage_type, critical, resistance, vulnerability, immunity }) => {
      const sheet = await store.getCharacter(character_id);
      if (kind === "damage") {
        let dmg = amount;
        const notes: string[] = [];
        if (immunity) { dmg = 0; notes.push("immune"); }
        else {
          if (resistance) { dmg = Math.floor(dmg / 2); notes.push("resistance"); }
          if (vulnerability) { dmg *= 2; notes.push("vulnerability"); }
        }
        const r = applyDamage(sheet, dmg, { type: damage_type, critical });
        await save(r.sheet);
        const prefix = notes.length ? `(${amount} -> ${dmg} after ${notes.join(", ")}) ` : "";
        return ok(`${prefix}${r.message}\n${hpLine(r.sheet)}${r.dead ? "\n**DEAD**" : ""}`);
      }
      if (kind === "heal") {
        const r = heal(sheet, amount);
        await save(r.sheet);
        return ok(`${r.message}\n${hpLine(r.sheet)}`);
      }
      const r = addTempHp(sheet, amount);
      await save(r.sheet);
      return ok(`${r.message}\n${hpLine(r.sheet)}`);
    }),
    { alwaysLoad: true },
  );

  const deathSaveTool = tool(
    "death_save",
    "Make a death saving throw for a character at 0 HP at the start of their turn (rolls the d20 unless roll is given). 10+ succeeds; 1 counts as two failures; 20 restores 1 HP; three successes = Stable; three failures = dead.",
    {
      character_id: characterId,
      roll: z.number().int().min(1).max(20).optional().describe("Use an already-rolled d20 instead of rolling"),
    },
    guard(async ({ character_id, roll: given }) => {
      const sheet = await store.getCharacter(character_id);
      const value = given ?? roll("1d20", { rng }).natural ?? 1;
      const r = deathSave(sheet, value);
      await save(r.sheet);
      return ok(`${r.message}\n${hpLine(r.sheet)}`);
    }),
    { alwaysLoad: true },
  );

  const spendResource = tool(
    "spend_resource",
    "Spend (or with restore=true, regain) a limited resource: kind \"slot\" (spell slot of `level`; falls back to a pact slot of that level), \"pact_slot\" (warlock Pact Magic), \"hit_die\" (marks one die spent without healing; use rest for short-rest healing), \"feature\" (a feature with limited uses, by `name`, e.g. \"Second Wind\"), or \"item\" (consume one of a stackable item by `name`, e.g. \"Potion of Healing\"). Fails with a clear message when nothing is left.",
    {
      character_id: characterId,
      kind: z.enum(["slot", "pact_slot", "hit_die", "feature", "item"]),
      level: z.number().int().min(1).max(9).optional().describe("Spell slot level for kind slot/pact_slot"),
      name: z.string().optional().describe("Feature or item name for kind feature/item"),
      count: z.number().int().min(1).optional().describe("How many to spend or restore (default 1)"),
      restore: z.boolean().optional().describe("Regain instead of spend"),
    },
    guard(async ({ character_id, kind, level, name, count, restore }) => {
      let sheet = await store.getCharacter(character_id);
      const n = count ?? 1;
      let text: string;
      switch (kind) {
        case "slot":
        case "pact_slot": {
          if (level === undefined && kind === "slot") throw new Error("level is required for kind slot.");
          const lvl = level ?? sheet.spellcasting?.pactSlots?.level ?? 1;
          const pact = kind === "pact_slot";
          if (restore) sheet = restoreSlot(sheet, lvl, { pact, count: n });
          else for (let i = 0; i < n; i++) sheet = spendSlot(sheet, lvl, { pact });
          const sc = sheet.spellcasting!;
          const slots = Object.entries(sc.slots).sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(([l, s]) => `L${l} ${s.max - s.used}/${s.max}`).join(", ");
          const pactStr = sc.pactSlots ? `; pact ${sc.pactSlots.max - sc.pactSlots.used}/${sc.pactSlots.max} (L${sc.pactSlots.level})` : "";
          text = `${restore ? "Restored" : "Spent"} ${n} level ${lvl} ${pact ? "pact " : ""}slot(s). Slots: ${slots || "none"}${pactStr}.`;
          break;
        }
        case "hit_die": {
          if (restore) {
            const s = structuredClone(sheet);
            let left = n;
            for (const hd of s.hitDice) { const back = Math.min(left, hd.used); hd.used -= back; left -= back; }
            sheet = s;
          } else {
            for (let i = 0; i < n; i++) sheet = spendHitDie(sheet).sheet;
          }
          text = `${restore ? "Restored" : "Spent"} ${n} hit die/dice. Remaining: ${sheet.hitDice.map((h) => `${h.total - h.used}/${h.total} d${h.die}`).join(", ") || "none"}.`;
          break;
        }
        case "feature": {
          if (!name) throw new Error("name is required for kind feature.");
          if (restore) sheet = restoreFeature(sheet, name, n);
          else for (let i = 0; i < n; i++) sheet = useFeature(sheet, name);
          const f = sheet.features.find((x) => x.name.toLowerCase() === name.toLowerCase()) ?? sheet.features.find((x) => x.name.toLowerCase().includes(name.toLowerCase()))!;
          text = `${restore ? "Restored" : "Used"} ${f.name}: ${f.uses!.max - f.uses!.used}/${f.uses!.max} uses left (recharges on ${f.uses!.recharge.replace("_", " ")}).`;
          break;
        }
        case "item": {
          if (!name) throw new Error("name is required for kind item.");
          if (restore) throw new Error("Use update_character to add items.");
          const r = useItem(sheet, name, n);
          sheet = r.sheet;
          text = `Used ${n} x ${r.item}; ${r.remaining} remaining.`;
          break;
        }
      }
      await save(sheet);
      return ok(text);
    }),
    { alwaysLoad: true },
  );

  const setConditionsTool = tool(
    "set_conditions",
    `Add or remove conditions on a character and/or set the exhaustion level (0-6). Conditions: ${Condition.options.join(", ")}. Returns the current conditions with their 2024 rules effects. Use adjust_hp for Unconscious caused by 0 HP; it is handled automatically.`,
    {
      character_id: characterId,
      add: z.array(z.string()).optional().describe("Conditions to add"),
      remove: z.array(z.string()).optional().describe("Conditions to remove"),
      exhaustion: z.number().int().min(0).max(6).optional().describe("New exhaustion level (absolute)"),
    },
    guard(async ({ character_id, add, remove, exhaustion }) => {
      let sheet = await store.getCharacter(character_id);
      sheet = setConditions(sheet, add ?? [], remove ?? []);
      if (exhaustion !== undefined) sheet = setExhaustion(sheet, exhaustion);
      await save(sheet);
      const lines = [`${sheet.name} conditions: ${sheet.conditions.join(", ") || "none"}; exhaustion ${sheet.exhaustion}.`];
      for (const c of sheet.conditions) lines.push(`- ${c}: ${conditionEffects(c)}`);
      if (sheet.exhaustion) lines.push(`- exhaustion ${sheet.exhaustion}: ${conditionEffects("exhaustion")}`);
      if (sheet.exhaustion >= 6) lines.push(`**${sheet.name} dies of exhaustion.**`);
      return ok(lines.join("\n"));
    }),
    { alwaysLoad: true },
  );

  const restTool = tool(
    "rest",
    "Take a Short Rest (1 hour: optionally spend hit dice to heal d+Con each, recharge short-rest features and pact slots) or a Long Rest (8 hours: full HP, all hit dice and spell slots, all features, exhaustion -1, temp HP end). Omit character_id to rest every character in the campaign (DM use).",
    {
      character_id: z.string().optional().describe("One character, or omit for the whole party"),
      kind: z.enum(["short", "long"]),
      hit_dice_to_spend: z.number().int().min(0).optional().describe("Short rest only: how many hit dice to spend (stops when HP is full)"),
    },
    guard(async ({ character_id, kind, hit_dice_to_spend }) => {
      const ids = character_id ? [character_id] : await store.listCharacterIds();
      const lines: string[] = [];
      for (const id of ids) {
        try {
          const sheet = await store.getCharacter(id);
          const r = kind === "short" ? shortRest(sheet, { hitDiceToSpend: hit_dice_to_spend, rng }) : longRest(sheet);
          await save(r.sheet);
          lines.push(r.message);
        } catch (e) {
          if (character_id) throw e;
          lines.push(`${id}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      return ok(lines.join("\n"));
    }),
    { alwaysLoad: true },
  );

  const readJournal = tool(
    "read_journal",
    "Read your character's private journal: your own memory of past events, relationships and intentions. Read it when you are spawned or when you need to recall something from earlier sessions.",
    { character_id: characterId },
    guard(async ({ character_id }) => {
      await store.getCharacter(character_id);
      const j = await store.readJournal(character_id);
      return ok(j.trim() || `(${character_id}'s journal is empty)`);
    }),
    { alwaysLoad: true },
  );

  const appendJournal = tool(
    "append_journal",
    "Append an entry to your character's private journal, in your character's voice: what happened, what you learned, how you feel, what you plan. Do this after significant events and at the end of a scene. The entry is stamped with the in-game time.",
    { character_id: characterId, text: z.string().min(1).describe("The journal entry (markdown)") },
    guard(async ({ character_id, text }) => {
      await store.getCharacter(character_id);
      await store.appendJournal(character_id, text);
      return ok(`Journal entry saved for ${character_id}.`);
    }),
    { alwaysLoad: true },
  );

  const readSoul = tool(
    "read_soul",
    "Read a character's soul file: the character bible that says who they are, how they talk, how they act, what they think of the others, and what they are carrying. A player reads their own; the DM may read any.",
    { character_id: characterId },
    guard(async ({ character_id }) => {
      await store.getCharacter(character_id);
      const t = await store.readSoul(character_id);
      return ok(t.trim() || `(${character_id} has no soul file yet)`);
    }),
    { alwaysLoad: true },
  );

  const writeSoul = tool(
    "write_soul",
    "Write a character's soul file (full replacement, markdown). The scribe writes it when a character is created. A player may rewrite their own as the character changes, for example to update what they think of the others; keep every section and change only what play has changed.",
    { character_id: characterId, text: z.string().min(1).describe("The whole soul file (markdown)") },
    guard(async ({ character_id, text }) => {
      await store.getCharacter(character_id);
      await store.writeSoul(character_id, text);
      return ok(`Soul file saved for ${character_id} (${text.length} characters).`);
    }),
    { alwaysLoad: true },
  );

  const appendSoul = tool(
    "append_soul",
    "Append a short dated entry to the 'Since then' section at the end of your character's soul file: how the character has changed, a new want, a changed opinion of someone. The rest of the file stays as it was. Use it when play changes who the character is, not for events (those go in the journal).",
    { character_id: characterId, text: z.string().min(1).describe("One to three sentences in the character's own words") },
    guard(async ({ character_id, text }) => {
      await store.getCharacter(character_id);
      const state = await store.getState();
      const when = state.inGameTime ? `Session ${state.sessionNumber}, ${state.inGameTime}` : `Session ${state.sessionNumber}`;
      const existing = (await store.readSoul(character_id)).replace(/\s+$/, "");
      const base = existing.includes("## Since then") ? existing : `${existing}\n\n## Since then`;
      await store.writeSoul(character_id, `${base}\n\n- ${when}: ${text.trim()}`);
      return ok(`Added to ${character_id}'s soul file under "Since then".`);
    }),
    { alwaysLoad: true },
  );

  const beatOrderTool = tool(
    "beat_order",
    "Decide the order in which the agent players act this beat. Call it once per beat with the situation (social: talking and persuading; danger: something threatening just happened; exploration: searching, travelling, noticing; puzzle: a problem to reason through; combat: use the initiative tracker; default: plain rotation). Optionally name a character the DM or another character addressed directly, who then goes first. Returns the ordered character ids and records who went first for next time.",
    {
      situation: z.enum(SITUATIONS).default("default"),
      addressed: z.string().optional().describe("Character id that was addressed by name, if any"),
    },
    guard(async ({ situation, addressed }) => {
      const sheets = (await store.listCharacters()).filter((c) => c.controller === "agent");
      const state = await store.getState();
      const order = beatOrder({ seats: sheets, situation, state, addressed });
      if (order.length) {
        const next = await store.saveState({ lastFirstSeat: order[0] });
        opts.onStateChange?.(next);
      }
      const names = order.map((id) => `${sheets.find((c) => c.id === id)?.name ?? id} (${id})`);
      return ok(order.length ? `Order this beat (${situation}): ${names.join(", then ")}` : "No agent players.");
    }),
    { alwaysLoad: true },
  );

  const readLog = tool(
    "read_log",
    "Read the last N entries of the current session's table transcript (what everyone said and did in public). Use it to catch up after being spawned or to check what was said.",
    { n: z.number().int().min(1).max(500).optional().describe("Number of entries (default 40)") },
    guard(async ({ n }) => {
      const entries = await store.readLog(n ?? 40);
      if (!entries.length) return ok("(the transcript is empty)");
      return ok(entries.map((l) => `**${l.from}**: ${l.text}`).join("\n\n"));
    }),
    { alwaysLoad: true },
  );

  const getState = tool(
    "get_state",
    "Read the campaign state: session number, scene, location, in-game time, combat flag, round, initiative order and whose turn it is.",
    {},
    guard(async () => ok(renderState(await store.getState()))),
    { alwaysLoad: true },
  );

  const updateState = tool(
    "update_state",
    "Update the campaign state (DM). Set any of scene, location, in_game_time, round, active_index, initiative (full list replaces), in_combat. Helpers: next_turn=true advances to the next combatant (wrapping increments the round); end_combat=true clears initiative and the combat flag. Keep in_game_time current so journals are dated.",
    {
      scene: z.string().optional().describe("One-line description of the current scene"),
      location: z.string().optional(),
      in_game_time: z.string().optional().describe("e.g. \"Day 3, late afternoon\""),
      in_combat: z.boolean().optional(),
      round: z.number().int().min(0).optional(),
      active_index: z.number().int().min(0).optional().describe("Index into the initiative list of the creature whose turn it is"),
      initiative: z.array(InitiativeEntry).optional().describe("Replace the initiative list (e.g. to update NPC hp or remove a dead creature)"),
      next_turn: z.boolean().optional().describe("Advance to the next combatant"),
      end_combat: z.boolean().optional().describe("Leave initiative; clears the order and round"),
    },
    guard(async (a) => {
      const current = await store.getState();
      const patch: Partial<CampaignState> = {};
      if (a.scene !== undefined) patch.scene = a.scene;
      if (a.location !== undefined) patch.location = a.location;
      if (a.in_game_time !== undefined) patch.inGameTime = a.in_game_time;
      if (a.in_combat !== undefined) patch.inCombat = a.in_combat;
      if (a.round !== undefined) patch.round = a.round;
      if (a.active_index !== undefined) patch.activeIndex = a.active_index;
      if (a.initiative !== undefined) patch.initiative = a.initiative;
      if (a.next_turn) {
        const order = patch.initiative ?? current.initiative;
        if (!order.length) throw new Error("No initiative order; use roll_initiative first.");
        const idx = (patch.activeIndex ?? current.activeIndex) + 1;
        if (idx >= order.length) {
          patch.activeIndex = 0;
          patch.round = (patch.round ?? current.round) + 1;
        } else {
          patch.activeIndex = idx;
        }
        patch.inCombat = true;
      }
      if (a.end_combat) {
        patch.inCombat = false;
        patch.initiative = [];
        patch.round = 0;
        patch.activeIndex = 0;
      }
      const state = await saveState(patch);
      return ok(renderState(state));
    }),
    { alwaysLoad: true },
  );

  const rollInitiative = tool(
    "roll_initiative",
    "Start combat (DM): rolls d20 + bonus for every listed combatant, sorts the order highest first (ties broken by bonus), stores it in the campaign state, sets in_combat and round 1. Include every PC (kind \"pc\", with their initiative bonus from get_character) and every monster/NPC (kind \"npc\", with hp and max_hp).",
    {
      combatants: z.array(z.object({
        id: z.string().describe("Character id for PCs; any unique slug for NPCs"),
        name: z.string(),
        bonus: z.number().int().describe("Initiative modifier"),
        kind: z.enum(["pc", "npc"]),
        hp: z.number().int().optional(),
        maxHp: z.number().int().optional(),
        advantage: z.boolean().optional(),
        disadvantage: z.boolean().optional(),
        notes: z.string().optional(),
      })).min(1),
    },
    guard(async ({ combatants }) => {
      const rolled = combatants.map((c) => {
        const r = roll(`1d20${c.bonus >= 0 ? "+" : ""}${c.bonus}`, { advantage: c.advantage, disadvantage: c.disadvantage, rng });
        return { entry: { id: c.id, name: c.name, initiative: r.total, kind: c.kind, hp: c.hp, maxHp: c.maxHp, notes: c.notes }, natural: r.natural ?? 0, bonus: c.bonus };
      });
      rolled.sort((a, b) => b.entry.initiative - a.entry.initiative || b.bonus - a.bonus || a.entry.name.localeCompare(b.entry.name));
      const initiative = rolled.map((r) => InitiativeEntry.parse(r.entry));
      const state = await saveState({ initiative, inCombat: true, round: 1, activeIndex: 0 });
      const lines = ["Initiative order (round 1):"];
      rolled.forEach((r, i) => lines.push(`${i + 1}. ${r.entry.name} ${r.entry.initiative} (rolled ${r.natural}${r.bonus >= 0 ? "+" : ""}${r.bonus})${r.entry.hp !== undefined ? ` HP ${r.entry.hp}${r.entry.maxHp !== undefined ? `/${r.entry.maxHp}` : ""}` : ""}`));
      lines.push(`First up: ${state.initiative[0]?.name}.`);
      return ok(lines.join("\n"));
    }),
    { alwaysLoad: true },
  );

  const dmKind = z.enum(["notes", "secrets", "npcs"]).describe("\"notes\" = prep and running notes, \"secrets\" = hidden plot facts, \"npcs\" = NPC roster");

  const readDmNotes = tool(
    "read_dm_notes",
    "Read the DM's private files (DM only): notes, secrets or npcs.",
    { kind: dmKind },
    guard(async ({ kind }) => ok((await store.readDmNotes(kind)).trim() || `(dm/${kind}.md is empty)`)),
    { alwaysLoad: true },
  );

  const writeDmNotes = tool(
    "write_dm_notes",
    "Write the DM's private files (DM only). append=true adds to the end (default); append=false replaces the whole file. Keep notes, secrets and the NPC roster up to date so a resumed DM can pick up the thread.",
    { kind: dmKind, text: z.string().min(1), append: z.boolean().optional().describe("Append (default true) or replace") },
    guard(async ({ kind, text, append }) => {
      await store.writeDmNotes(kind, text, { append: append ?? true });
      return ok(`dm/${kind}.md ${append === false ? "replaced" : "updated"}.`);
    }),
    { alwaysLoad: true },
  );

  const readWorld = tool(
    "read_world",
    "Read world.md: the shared setting knowledge (places, factions, history, common knowledge) every seat may know.",
    {},
    guard(async () => ok((await store.readWorld()).trim() || "(world.md is empty)")),
    { alwaysLoad: true },
  );

  const writeWorld = tool(
    "write_world",
    "Write world.md, the shared setting document (DM/worldbuilder only). append=true adds a section to the end; otherwise the file is replaced. Only put facts here that the players may know.",
    { text: z.string().min(1), append: z.boolean().optional().describe("Append instead of replacing (default false)") },
    guard(async ({ text, append }) => {
      await store.writeWorld(text, { append: append ?? false });
      return ok(`world.md ${append ? "appended" : "written"}.`);
    }),
    { alwaysLoad: true },
  );

  const levelUp = tool(
    "level_up",
    `Advance a character one level in a class (DM): raises the class level and hit dice, adds HP (fixed average + Con, or hp_roll), updates spell slots per the 2024 tables, records stub features for the level, and reports pending choices (subclass at 3, ASI/feat, Epic Boon at 19). Classes: ${Object.keys(CLASS_HIT_DIE).join(", ")}. Pass a new class to multiclass.`,
    {
      character_id: characterId,
      class: z.string().describe("Class index, e.g. \"fighter\""),
      hp_roll: z.number().int().min(1).optional().describe("Rolled hit die value; omit for the fixed average"),
      subclass: z.string().optional().describe("Subclass index chosen at level 3, e.g. \"champion\""),
      feat: z.string().optional().describe("Feat index taken at an ASI level or as the Epic Boon"),
      ability_increases: z.record(z.enum(["str", "dex", "con", "int", "wis", "cha"]), z.number().int().min(1).max(2)).optional().describe("ASI, e.g. {\"str\": 2} or {\"str\": 1, \"con\": 1}"),
    },
    guard(async ({ character_id, class: cls, hp_roll, subclass, feat, ability_increases }) => {
      const sheet = await store.getCharacter(character_id);
      const r = applyLevelUp(sheet, { class: cls, hpRoll: hp_roll ?? "average", choices: { subclass, feat, abilityIncreases: ability_increases } });
      await save(r.sheet);
      const lines = [r.message];
      if (r.pending.length) { lines.push("Pending:"); for (const p of r.pending) lines.push(`- ${p}`); }
      return ok(lines.join("\n"));
    }),
    { alwaysLoad: true },
  );

  return [
    rollDice, getCharacter, updateCharacter, adjustHp, deathSaveTool, spendResource, setConditionsTool, restTool,
    readJournal, appendJournal, readSoul, writeSoul, appendSoul, readLog, beatOrderTool, getState, updateState, rollInitiative, readDmNotes, writeDmNotes,
    readWorld, writeWorld, levelUp,
  ] as ReturnType<typeof tool>[];
}

export function renderState(s: CampaignState): string {
  const lines = [
    `Session ${s.sessionNumber}${s.inGameTime ? ` | ${s.inGameTime}` : ""}`,
    `Location: ${s.location || "(unset)"}`,
    `Scene: ${s.scene || "(unset)"}`,
  ];
  if (s.inCombat) {
    lines.push(`In combat, round ${s.round}. Initiative:`);
    s.initiative.forEach((e, i) => {
      const hp = e.hp !== undefined ? ` HP ${e.hp}${e.maxHp !== undefined ? `/${e.maxHp}` : ""}` : "";
      lines.push(`${i === s.activeIndex ? "->" : "  "} ${e.initiative} ${e.name} (${e.kind})${hp}${e.notes ? ` - ${e.notes}` : ""}`);
    });
  } else {
    lines.push("Not in combat.");
  }
  return lines.join("\n");
}
