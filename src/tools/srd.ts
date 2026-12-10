/**
 * SRD lookup tools for the in-process "dnd" MCP server.
 *
 * Tool names as seen by agents are `mcp__dnd__srd_search`, `mcp__dnd__srd_get`,
 * `mcp__dnd__srd_rule`, and `mcp__dnd__srd_class_spells`.
 */
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { SRD_KINDS, type Srd, type SrdKind } from "../srd/index.js";

const KIND_LIST = SRD_KINDS.join(", ");

const RULE_TEXT_CAP = 6000;

function text(t: string) {
  return { content: [{ type: "text" as const, text: t }] };
}

function hitsMarkdown(hits: ReturnType<Srd["search"]>): string {
  return hits.map((h) => `- **${h.name}** (${h.kind} \`${h.index}\`) — ${h.summary}`).join("\n");
}

export function srdTools(srd: Srd): ReturnType<typeof tool>[] {
  const kindSchema = z.enum(SRD_KINDS as [SrdKind, ...SrdKind[]]);

  const srdSearch = tool(
    "srd_search",
    "Fuzzy search the SRD 5.2.1 (D&D 2024 rules) for spells, monsters, equipment, magic items, classes, subclasses, " +
      "species, backgrounds, feats, class features, species traits, conditions, skills, weapon properties, poisons, and rules sections. " +
      "Use this when you know roughly what something is called but not its exact index, or to see what options exist " +
      "(e.g. 'fire', 'goblin', 'healing potion', 'sword'). Returns a ranked list with one-line summaries and the index " +
      "to pass to srd_get. Narrow with `kind` when you know the category.",
    {
      query: z.string().describe("Search words, e.g. 'fire bolt', 'goblin', 'chain mail', 'wood elf'"),
      kind: kindSchema.optional().describe(`Restrict to one kind: ${KIND_LIST}`),
      limit: z.number().int().min(1).max(50).optional().describe("Max hits (default 8)"),
    },
    async ({ query, kind, limit }) => {
      const hits = srd.search(query, { kind, limit: limit ?? 8 });
      if (hits.length === 0) return text(`No SRD entries match "${query}"${kind ? ` in ${kind}` : ""}.`);
      return text(`Results for "${query}"${kind ? ` (${kind})` : ""}:\n${hitsMarkdown(hits)}`);
    },
    { alwaysLoad: true },
  );

  const srdGet = tool(
    "srd_get",
    "Look up the exact text of one SRD 5.2.1 record by kind and index: a spell, a full monster stat block, a weapon or armor " +
      "or adventuring gear item, a magic item, a class (with level table and feature list), a subclass, a species or subspecies " +
      "(with trait text), a background, a feat, a class feature, a species trait, a condition, a skill, a weapon mastery property, " +
      "a poison, or a rules section. Use this before adjudicating anything mechanical so the numbers and wording are exact. " +
      "Indexes are kebab-case names (e.g. spells/fireball, monsters/goblin-warrior, equipment/longsword, classes/fighter, " +
      "subclasses/champion, species/elf, subspecies/elven-lineage-wood-elf, backgrounds/soldier, feats/alert); a plain name " +
      "like 'Fire Bolt' also works. If nothing matches, the closest search hits are returned instead.",
    {
      kind: kindSchema.describe(`One of: ${KIND_LIST}`),
      index: z.string().describe("Record index (kebab-case) or exact name"),
    },
    async ({ kind, index }) => {
      const md = srd.render(kind, index);
      if (md) return text(md);
      let hits = srd.search(index, { kind, limit: 6 });
      if (hits.length === 0) hits = srd.search(index, { limit: 6 });
      if (hits.length === 0) return text(`No ${kind} record named "${index}", and nothing similar in the SRD. Try srd_search with different words.`);
      return text(`No ${kind} record with index "${index}". Did you mean:\n${hitsMarkdown(hits)}`);
    },
    { alwaysLoad: true },
  );

  const srdRule = tool(
    "srd_rule",
    "Fetch the rules text for a game concept from the SRD 5.2.1 rules chapters (Playing the Game, Character Creation, " +
      "Equipment, Spells/spellcasting, Rules Glossary, Gameplay Toolbox). Use it to settle how a rule works: conditions " +
      "(grappled, prone), actions (Dodge, Help, Hide), cover, opportunity attacks, death saves, resting, concentration, " +
      "spell slots, multiclassing, travel, falling, suffocation, encounter building, traps, poisons, and so on. " +
      "Accepts plain words ('grappled', 'opportunity attack', 'long rest') or a path ('Rules Glossary > Grappled', " +
      "'Playing the Game > Combat'). Returns the most relevant sections first, capped at about 6000 characters.",
    {
      query: z.string().describe("Rule name, concept, or 'Chapter > Section' path"),
    },
    async ({ query }) => {
      const sections = srd.rulesSection(query, 6);
      if (sections.length === 0) return text(`No rules section matches "${query}". Try srd_search with kind "rules" or different words.`);
      const parts: string[] = [];
      let used = 0;
      for (const s of sections) {
        const header = `## ${s.title}\n\n`;
        if (used + header.length >= RULE_TEXT_CAP) break;
        let body = s.text;
        if (used + header.length + body.length > RULE_TEXT_CAP) {
          body = body.slice(0, RULE_TEXT_CAP - used - header.length).replace(/\s+\S*$/, "") + "\n[...truncated; ask for this section by path for the rest]";
        }
        parts.push(header + body);
        used += header.length + body.length;
        if (used >= RULE_TEXT_CAP) break;
      }
      return text(parts.join("\n\n"));
    },
    { alwaysLoad: true },
  );

  const srdClassSpells = tool(
    "srd_class_spells",
    "List every SRD spell on a class's spell list (bard, cleric, druid, paladin, ranger, sorcerer, warlock, wizard), " +
      "optionally only up to a given spell level. Use it when choosing cantrips or prepared spells for a character, " +
      "or to check whether a class can cast a particular spell. Returns name, index, and level; use srd_get spells <index> " +
      "for a spell's full text.",
    {
      class: z.string().describe("Class index, e.g. 'wizard'"),
      maxLevel: z.number().int().min(0).max(9).optional().describe("Highest spell level to include (0 = cantrips only)"),
    },
    async ({ class: cls, maxLevel }) => {
      const key = cls.trim().toLowerCase();
      const spells = srd.classSpellList(key).filter((s) => maxLevel === undefined || s.level <= maxLevel);
      if (spells.length === 0) {
        const known = srd.list("classes").map((c) => c.index).join(", ");
        return text(`No spells found for class "${cls}"${maxLevel !== undefined ? ` up to level ${maxLevel}` : ""}. Spellcasting classes: ${known}.`);
      }
      const byLevel = new Map<number, string[]>();
      for (const s of spells) {
        const arr = byLevel.get(s.level) ?? [];
        arr.push(`${s.name} (\`${s.index}\`)`);
        byLevel.set(s.level, arr);
      }
      const lines: string[] = [`# ${key} spell list${maxLevel !== undefined ? ` (up to level ${maxLevel})` : ""}: ${spells.length} spells`];
      for (const [level, arr] of [...byLevel.entries()].sort((a, b) => a[0] - b[0])) {
        lines.push("", `**${level === 0 ? "Cantrips" : `Level ${level}`}:** ${arr.join(", ")}`);
      }
      return text(lines.join("\n"));
    },
    { alwaysLoad: true },
  );

  // Each definition is typed with its own zod shape; the handler parameter is
  // contravariant, so widen explicitly to the generic definition type.
  return [srdSearch, srdGet, srdRule, srdClassSpells] as unknown as ReturnType<typeof tool>[];
}
