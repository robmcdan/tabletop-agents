/**
 * MCP tools for character and NPC generation, exposed to the coordinator,
 * DM, and scribe agents as mcp__dnd__generate_character / generate_npc.
 */
import { tool, type SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Srd } from "../srd/index.js";
import type { CharacterSheet } from "../rules/schema.js";
import { generateCharacter } from "../chargen/index.js";
import { generateNpc, renderNpc } from "../chargen/npc.js";
import { abilityMod, profBonus } from "../chargen/level.js";
import { derive, renderSheet } from "../rules/derive.js";

/** Structural view of src/campaign/store.ts so this module compiles independently. */
export interface CharacterStoreLike {
  saveCharacter(sheet: CharacterSheet): Promise<unknown> | unknown;
  listCharacters(): Promise<CharacterSheet[]> | CharacterSheet[];
}

export interface ChargenToolOptions {
  onSheetChange?: (sheet: CharacterSheet) => void;
}

/** Full sheet via the rules engine; falls back to a compact local summary if rendering throws. */
function renderWithRules(sheet: CharacterSheet): string {
  try {
    return renderSheet(sheet, derive(sheet));
  } catch {
    return summarizeSheet(sheet);
  }
}

export function summarizeSheet(s: CharacterSheet): string {
  const cls = s.classes.map((c) => `${cap(c.class)}${c.subclass ? ` (${cap(c.subclass)})` : ""} ${c.level}`).join(" / ");
  const level = s.classes.reduce((n, c) => n + c.level, 0);
  const ab = (["str", "dex", "con", "int", "wis", "cha"] as const)
    .map((k) => `${k.toUpperCase()} ${s.abilities[k]} (${fmt(abilityMod(s.abilities[k]))})`)
    .join(", ");
  const lines = [
    `# ${s.name} (\`${s.id}\`)`,
    `${cap(s.species)}${s.lineage ? ` (${cap(s.lineage)})` : ""} ${cls}, ${cap(s.background)}, ${cap(s.alignment)}. Controller: ${s.controller}${s.model ? ` (${s.model})` : ""}.`,
    `HP ${s.hp.current}/${s.hp.max}, Speed ${s.speed} ft, Size ${s.size}, Proficiency +${profBonus(level)}.`,
    `Abilities: ${ab}.`,
    `Saves: ${s.proficiencies.saves.map((x) => x.toUpperCase()).join(", ") || "none"}. Skills: ${s.proficiencies.skills.map(cap).join(", ") || "none"}${s.proficiencies.expertise.length ? ` (expertise: ${s.proficiencies.expertise.map(cap).join(", ")})` : ""}.`,
    `Armor: ${s.proficiencies.armor.map(cap).join(", ") || "none"}. Weapons: ${s.proficiencies.weapons.map(cap).join(", ") || "none"}. Tools: ${s.proficiencies.tools.map(cap).join(", ") || "none"}. Languages: ${s.proficiencies.languages.map(cap).join(", ")}.`,
  ];
  if (s.weaponMasteries.length) lines.push(`Weapon Mastery: ${s.weaponMasteries.map(cap).join(", ")}.`);
  if (s.feats.length) lines.push(`Feats: ${s.feats.map(cap).join(", ")}.`);
  lines.push(`Equipment: ${s.equipment.map((i) => `${i.name}${i.quantity > 1 ? ` x${i.quantity}` : ""}${i.equipped ? " (equipped)" : ""}`).join(", ")}. Coins: ${s.coins.gp} gp.`);
  if (s.spellcasting) {
    const sc = s.spellcasting;
    const slots = Object.entries(sc.slots).map(([lv, v]) => `L${lv}: ${v.max}`).join(", ");
    lines.push(`Spellcasting (${sc.ability.toUpperCase()}): cantrips ${sc.cantrips.map(cap).join(", ") || "none"}; prepared ${sc.prepared.map(cap).join(", ") || "none"}${sc.alwaysPrepared.length ? `; always prepared ${sc.alwaysPrepared.map(cap).join(", ")}` : ""}. Slots: ${slots || "none"}${sc.pactSlots ? `; pact slots ${sc.pactSlots.max} x level ${sc.pactSlots.level}` : ""}.`);
  }
  lines.push(`Features: ${s.features.map((f) => f.name + (f.uses ? ` [${f.uses.max}/${f.uses.recharge.replace("_", " ")}]` : "")).join("; ")}.`);
  const p = s.personality;
  lines.push(`Appearance: ${p.appearance}`);
  if (p.traits.length) lines.push(`Traits: ${p.traits.join(" ")}`);
  if (p.ideals.length) lines.push(`Ideal: ${p.ideals.join(" ")}`);
  if (p.bonds.length) lines.push(`Bond: ${p.bonds.join(" ")}`);
  if (p.flaws.length) lines.push(`Flaw: ${p.flaws.join(" ")}`);
  if (p.goals.length) lines.push(`Goals: ${p.goals.join(" ")}`);
  return lines.join("\n");
}

function cap(s: string): string {
  return s.split(/[-_]/).map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}
function fmt(n: number): string {
  return n >= 0 ? `+${n}` : String(n);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function chargenTools(srd: Srd, store: CharacterStoreLike, opts: ChargenToolOptions = {}): SdkMcpToolDefinition<any>[] {
  const generateCharacterTool = tool(
    "generate_character",
    "Build a mechanically complete D&D 2024 (SRD 5.2.1) character sheet from SRD data and save it to the campaign. " +
      "The scribe or coordinator calls this FIRST to get a valid sheet (class, species, background, abilities, equipment, spells, features, and table-driven personality traits/ideals/bonds/flaws/goals/appearance); " +
      "then the scribe adds backstory, secrets, and voice with update_character. Omitted fields are chosen to complement the existing party. " +
      "Returns the new character id and a markdown summary.",
    {
      name: z.string().optional().describe("Character name; generated from species-flavored tables if omitted"),
      species: z.string().optional().describe("SRD species index: dragonborn, dwarf, elf, gnome, goliath, halfling, human, orc, tiefling"),
      lineage: z.string().optional().describe("Sub-option where the species has one, e.g. high-elf, drow, wood-elf, red (dragonborn), infernal, rock-gnome, stones-endurance"),
      class: z.string().optional().describe("SRD class index, e.g. fighter, wizard, cleric"),
      background: z.string().optional().describe("SRD background index: acolyte, criminal, sage, soldier"),
      level: z.number().int().min(1).max(20).optional().describe("Character level, default 1"),
      method: z.enum(["standard", "pointbuy", "roll"]).optional().describe("Ability score method, default standard array"),
      alignment: z.string().optional().describe("e.g. neutral-good; random non-evil if omitted"),
      controller: z.enum(["agent", "human"]).describe("Who plays this character"),
      model: z.string().optional().describe("Model alias for an agent-controlled character"),
      wishes: z.string().optional().describe("Free text from the human player; only biases obvious picks such as 'archer' or 'dwarf'"),
    },
    async (args) => {
      try {
        const party = await store.listCharacters();
        const sheet = generateCharacter(srd, {
          name: args.name,
          species: args.species,
          lineage: args.lineage,
          class: args.class,
          background: args.background,
          level: args.level,
          method: args.method,
          alignment: args.alignment,
          controller: args.controller,
          model: args.model,
          wishes: args.wishes,
          party,
        });
        await store.saveCharacter(sheet);
        opts.onSheetChange?.(sheet);
        const summary = renderWithRules(sheet);
        return { content: [{ type: "text", text: `Created character \`${sheet.id}\` (${sheet.name}).\n\n${summary}` }] };
      } catch (err) {
        return { content: [{ type: "text", text: `generate_character failed: ${(err as Error).message}` }], isError: true };
      }
    },
    { alwaysLoad: true },
  );

  const generateNpcTool = tool(
    "generate_npc",
    "Generate one or more NPCs for the DM: a fitting SRD 2024 stat block for the role (guard, innkeeper, cultist, noble, priest, scout, bandit leader, hermit, scholar, ...), " +
      "a species-flavored name, appearance, mannerism, voice, want, secret, and attitude, rendered as markdown blocks. Nothing is saved; append the result to dm/npcs.md with write_dm_notes.",
    {
      name: z.string().optional().describe("Force a name (only sensible with count 1)"),
      species: z.string().optional().describe("Species index; random if omitted"),
      role: z.string().optional().describe("Role or occupation, e.g. 'guard captain', 'innkeeper', 'cult leader'"),
      statBlock: z.string().optional().describe("Force an SRD monster index, e.g. 'knight'"),
      count: z.number().int().min(1).max(5).optional().describe("How many NPCs, 1-5, default 1"),
    },
    async (args) => {
      try {
        const count = Math.min(5, Math.max(1, args.count ?? 1));
        const blocks: string[] = [];
        for (let i = 0; i < count; i++) {
          const npc = generateNpc(srd, { name: count === 1 ? args.name : undefined, species: args.species, role: args.role, statBlock: args.statBlock });
          blocks.push(renderNpc(npc));
        }
        return { content: [{ type: "text", text: blocks.join("\n\n") }] };
      } catch (err) {
        return { content: [{ type: "text", text: `generate_npc failed: ${(err as Error).message}` }], isError: true };
      }
    },
    { alwaysLoad: true },
  );

  return [generateCharacterTool, generateNpcTool];
}
