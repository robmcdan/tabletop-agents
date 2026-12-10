/**
 * SRD 5.2.1 (D&D 2024 rules) data layer.
 *
 * Loads the JSON files under data/srd/2024/ (fetched by scripts/fetch-srd.ts
 * from the 5e-bits/5e-srd-api project) plus the extracted rules chapters under
 * data/srd/2024/rules/ (scripts/extract-rules.ts), indexes them, and renders
 * records as compact markdown for LLM consumption.
 *
 * Everything is synchronous and memoized per data directory.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type SrdKind =
  | "ability-scores" | "alignments" | "backgrounds" | "classes" | "conditions"
  | "damage-types" | "equipment-categories" | "equipment" | "feats" | "features"
  | "languages" | "levels" | "magic-items" | "magic-schools" | "monsters" | "poisons"
  | "proficiencies" | "skills" | "species" | "spells" | "subclasses" | "subspecies"
  | "traits" | "weapon-mastery-properties" | "weapon-properties" | "rules";

/** Kinds backed by a JSON file (everything except "rules"). */
export const SRD_DATA_KINDS = [
  "ability-scores", "alignments", "backgrounds", "classes", "conditions",
  "damage-types", "equipment-categories", "equipment", "feats", "features",
  "languages", "levels", "magic-items", "magic-schools", "monsters", "poisons",
  "proficiencies", "skills", "species", "spells", "subclasses", "subspecies",
  "traits", "weapon-mastery-properties", "weapon-properties",
] as const satisfies readonly SrdKind[];

export const SRD_KINDS: readonly SrdKind[] = [...SRD_DATA_KINDS, "rules"];

export function isSrdKind(s: string): s is SrdKind {
  return (SRD_KINDS as readonly string[]).includes(s);
}

export interface SrdHit {
  kind: SrdKind;
  index: string;
  name: string;
  score: number;
  summary: string;
}

export interface RulesSection {
  /** Unique id: "<chapter-slug>/<section-slug>" */
  index: string;
  /** Heading text, e.g. "Grappled [Condition]" */
  name: string;
  chapter: string;
  heading: string;
  slug: string;
  level: number;
  /** "Chapter > Section > Subsection" */
  path: string;
  file: string;
  startLine: number;
  endLine: number;
  /** Section body (heading line excluded). */
  text: string;
}

export interface Srd {
  /** Data directory this instance was loaded from. */
  readonly dataDir: string;
  list(kind: SrdKind): { index: string; name: string }[];
  /** Exact index, then case-insensitive name match (and slug match for rules). */
  get<T = any>(kind: SrdKind, index: string): T | undefined;
  /** Fuzzy, tokenized search; name matches are boosted. */
  search(query: string, opts?: { kind?: SrdKind; limit?: number }): SrdHit[];
  /** Markdown suitable for an LLM: compact, complete, no URLs. */
  render(kind: SrdKind, index: string): string | undefined;
  /** Class level rows from levels.json (subclass rows excluded), sorted by level. */
  classLevels(classIndex: string): any[];
  /** Subclass level rows from levels.json (e.g. "champion"), sorted by level. */
  subclassLevels(subclassIndex: string): any[];
  classSpellList(classIndex: string): { index: string; name: string; level: number }[];
  /** Search rules/index.json headings plus body text. Most relevant first. */
  rulesSection(query: string, limit?: number): { title: string; text: string }[];
}

// ------------------------------------------------------------------ helpers

type AnyRecord = { index: string; name: string; [k: string]: any };

const SKIP_KEYS = new Set(["url", "image", "index"]);

function slugify(s: string): string {
  return s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function tokenize(s: string): string[] {
  return s.toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9]+/).filter((t) => t.length > 0);
}

function fmtMod(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

function fmtCr(cr: number): string {
  if (cr === 0.125) return "1/8";
  if (cr === 0.25) return "1/4";
  if (cr === 0.5) return "1/2";
  return String(cr);
}

function fmtCost(cost: any): string {
  if (!cost) return "";
  if (typeof cost === "number") return `${cost} GP`;
  return `${cost.quantity} ${String(cost.unit).toUpperCase()}`;
}

function fmtWeight(w: any): string {
  if (w === undefined || w === null) return "";
  return `${w} lb.`;
}

function names(arr: any[] | undefined): string {
  return (arr ?? []).map((x) => (typeof x === "string" ? x : x?.name ?? x?.index ?? "")).filter(Boolean).join(", ");
}

/** Normalize description text: unindent wrapped lines, keep paragraph breaks. */
function cleanText(s: string | undefined | null): string {
  if (!s) return "";
  return String(s).replace(/\r/g, "").split("\n").map((l) => l.trim()).join("\n").trim();
}

function titleCaseWords(s: string): string {
  return s.replace(/(^|[\s_-])([a-z])/g, (_m, p, c) => p + c.toUpperCase());
}

function fmtUsage(u: any): string {
  if (!u) return "";
  switch (u.type) {
    case "per day": {
      let s = `${u.times}/Day`;
      if (u.times_in_lair) s += `, or ${u.times_in_lair}/Day in Lair`;
      return s;
    }
    case "recharge on roll":
      return u.min_value === 6 ? "Recharge 6" : `Recharge ${u.min_value}–6`;
    case "recharge after rest":
      return `Recharge after a ${(u.rest_types ?? []).map(titleCaseWords).join(" or ")} Rest`;
    case "at will":
      return "At Will";
    case "per turn":
      return `${u.times}/Turn`;
    default: {
      const parts = [u.type, u.times, u.dice, u.min_value].filter((x) => x !== undefined && x !== null);
      return parts.join(" ");
    }
  }
}

/** Collect all human-readable string content of a record for searching. */
function collectText(v: any, out: string[], depth = 0): void {
  if (v === null || v === undefined || depth > 6) return;
  if (typeof v === "string") { out.push(v); return; }
  if (typeof v === "number" || typeof v === "boolean") { out.push(String(v)); return; }
  if (Array.isArray(v)) { for (const x of v) collectText(x, out, depth + 1); return; }
  if (typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (SKIP_KEYS.has(k)) continue;
      collectText(x, out, depth + 1);
    }
  }
}

function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev.splice(0, prev.length, ...cur);
  }
  return prev[b.length];
}

// ------------------------------------------------------------------ summaries

function spellLevelText(level: number, school?: string): string {
  if (level === 0) return `${school ?? ""} Cantrip`.trim();
  return `Level ${level} ${school ?? ""}`.trim();
}

function summarize(kind: SrdKind, r: any): string {
  switch (kind) {
    case "spells":
      return `${spellLevelText(r.level, r.school?.name)}; ${r.casting_time}; ${r.range}; ${names(r.classes)}`;
    case "monsters":
      return `${r.size} ${r.type}, CR ${fmtCr(r.challenge_rating)}, AC ${r.armor_class?.[0]?.value}, HP ${r.hit_points}`;
    case "equipment": {
      const cat = r.equipment_categories?.[0]?.name ?? "";
      const bits = [cat, fmtCost(r.cost)];
      if (r.damage) bits.push(`${r.damage.damage_dice} ${r.damage.damage_type?.name}`);
      if (r.armor_class) bits.push(`AC ${r.armor_class.base}`);
      return bits.filter(Boolean).join("; ");
    }
    case "magic-items":
      return `${r.equipment_category?.name ?? ""}, ${r.rarity?.name ?? ""}${r.attunement ? ", requires attunement" : ""}`;
    case "classes":
      return `Hit die d${r.hit_die}; primary ${r.primary_ability?.desc ?? ""}; saves ${names(r.saving_throws)}`;
    case "subclasses":
      return `${r.class?.name} subclass: ${r.summary ?? ""}`;
    case "species":
      return `${r.type ?? "Humanoid"}, ${r.size ?? "Small or Medium"}, speed ${r.speed}; traits: ${names(r.traits)}`;
    case "subspecies":
      return `${r.species?.name} option; traits: ${names(r.traits)}`;
    case "backgrounds":
      return `Abilities ${names(r.ability_scores)}; feat ${r.feat?.name}${r.feat?.note ? ` (${r.feat.note})` : ""}; ${names(r.proficiencies)}`;
    case "feats":
      return `${titleCaseWords(String(r.type ?? ""))} feat${r.prerequisite_options?.desc ? ` (prereq: ${r.prerequisite_options.desc})` : ""}`;
    case "features":
      return `${r.subclass?.name ?? r.class?.name ?? ""} feature, ${r.level?.name ?? ""}`;
    case "traits":
      return `Species trait (${names(r.species) || names(r.subspecies)})`;
    case "levels":
      return `${r.class?.name ?? ""}${r.subclass ? ` (${r.subclass.name})` : ""} level ${r.level}: ${names(r.features) || "no new features"}`;
    case "skills":
      return `${r.ability_score?.name ?? ""} skill: ${r.description ?? ""}`;
    case "poisons":
      return `${titleCaseWords(String(r.type ?? ""))} poison, ${fmtCost(r.cost)}`;
    case "proficiencies":
      return `${r.type ?? ""} proficiency`;
    case "equipment-categories":
      return `${(r.equipment ?? []).length} items`;
    case "rules":
      return r.path ?? "";
    default: {
      const d = r.description ?? r.desc;
      const text = Array.isArray(d) ? d.join(" ") : typeof d === "string" ? d : "";
      return text.replace(/\s+/g, " ").slice(0, 120);
    }
  }
}

// ------------------------------------------------------------------ renderers

function renderSpell(r: any): string {
  const lines: string[] = [`# ${r.name}`];
  lines.push(`*${spellLevelText(r.level, r.school?.name)} (${names(r.classes)})*`);
  lines.push("");
  lines.push(`- **Casting Time:** ${r.casting_time}${r.ritual ? " or Ritual" : ""}`);
  lines.push(`- **Range:** ${r.range}`);
  const comps = (r.components ?? []).join(", ") + (r.material ? ` (${r.material})` : "");
  lines.push(`- **Components:** ${comps}`);
  lines.push(`- **Duration:** ${r.concentration ? "Concentration, " : ""}${r.duration}`);
  if (r.attack_type) lines.push(`- **Attack:** ${titleCaseWords(r.attack_type)} spell attack`);
  if (r.dc) lines.push(`- **Save:** ${r.dc.dc_type?.name} saving throw${r.dc.dc_success ? ` (${r.dc.dc_success} on success)` : ""}`);
  if (r.area_of_effect) lines.push(`- **Area:** ${r.area_of_effect.size}-foot ${r.area_of_effect.type}`);
  if (r.damage) {
    const dt = r.damage.damage_type?.name ? `${r.damage.damage_type.name} ` : "";
    if (r.damage.damage_at_slot_level) {
      const parts = Object.entries(r.damage.damage_at_slot_level).map(([l, d]) => `slot ${l}: ${d}`);
      lines.push(`- **Damage:** ${dt}${parts.join(", ")}`);
    }
    if (r.damage.damage_at_character_level) {
      const parts = Object.entries(r.damage.damage_at_character_level).map(([l, d]) => `level ${l}: ${d}`);
      lines.push(`- **Damage:** ${dt}${parts.join(", ")}`);
    }
  }
  if (r.heal_at_slot_level) {
    const parts = Object.entries(r.heal_at_slot_level).map(([l, d]) => `slot ${l}: ${d}`);
    lines.push(`- **Healing:** ${parts.join(", ")}`);
  }
  lines.push("", cleanText(r.description));
  if (r.higher_level) lines.push("", `**Using a Higher-Level Spell Slot.** ${cleanText(r.higher_level)}`);
  return lines.join("\n");
}

function renderActionList(title: string, items: any[] | undefined, lines: string[]): void {
  if (!items || items.length === 0) return;
  lines.push("", `## ${title}`);
  for (const a of items) {
    const usage = fmtUsage(a.usage);
    lines.push(`**${a.name}${usage ? ` (${usage})` : ""}.** ${cleanText(a.desc)}`);
    if (a.spellcasting?.spells?.length) {
      // 2024 stat blocks group innate spells by usage ("At Will:", "1/Day Each:").
      const groups = new Map<string, string[]>();
      for (const sp of a.spellcasting.spells) {
        const key = sp.usage ? fmtUsage(sp.usage) : "At Will";
        const arr = groups.get(key) ?? [];
        arr.push(`${sp.name}${sp.level !== undefined && sp.notes ? ` (${sp.notes})` : ""}`);
        groups.set(key, arr);
      }
      for (const [key, arr] of groups) lines.push(`- *${key}${arr.length > 1 && key !== "At Will" ? " Each" : ""}:* ${arr.join(", ")}`);
    }
  }
}

function renderMonster(r: any): string {
  const lines: string[] = [`# ${r.name}`];
  lines.push(`*${r.size} ${titleCaseWords(String(r.type))}${r.subtype ? ` (${r.subtype})` : ""}, ${titleCaseWords(String(r.alignment))}*`, "");
  const ac = (r.armor_class ?? []).map((a: any) => `${a.value}${a.armor?.length ? ` (${names(a.armor)})` : a.type && a.type !== "dex" && a.type !== "natural" ? ` (${a.type})` : ""}`).join(", ");
  lines.push(`**AC** ${ac}  **HP** ${r.hit_points} (${r.hit_dice ?? r.hit_points_roll})`);
  const speed = Object.entries(r.speed ?? {})
    .filter(([k, v]) => k !== "hover" && v)
    .map(([k, v]) => (k === "walk" ? String(v) : `${titleCaseWords(k)} ${v}`));
  if (r.speed?.hover) speed.push("(hover)");
  lines.push(`**Speed** ${speed.join(", ")}`, "");

  const saves = new Map<string, number>();
  const skills: string[] = [];
  for (const p of r.proficiencies ?? []) {
    const idx: string = p.proficiency?.index ?? "";
    if (idx.startsWith("saving-throw-")) saves.set(idx.slice("saving-throw-".length), p.value);
    else if (idx.startsWith("skill-")) skills.push(`${p.proficiency.name.replace(/^Skill: /, "")} ${fmtMod(p.value)}`);
  }
  lines.push("| Ability | Score | Mod | Save |", "|---|---|---|---|");
  for (const [key, label] of [["strength", "Str"], ["dexterity", "Dex"], ["constitution", "Con"], ["intelligence", "Int"], ["wisdom", "Wis"], ["charisma", "Cha"]] as const) {
    const score = r[key];
    const mod = abilityMod(score);
    const save = saves.get(label.toLowerCase()) ?? mod;
    lines.push(`| ${label} | ${score} | ${fmtMod(mod)} | ${fmtMod(save)} |`);
  }
  lines.push("");
  if (skills.length) lines.push(`**Skills** ${skills.join(", ")}`);
  if (r.damage_vulnerabilities?.length) lines.push(`**Vulnerabilities** ${titleCaseWords(names(r.damage_vulnerabilities))}`);
  if (r.damage_resistances?.length) lines.push(`**Resistances** ${titleCaseWords(names(r.damage_resistances))}`);
  const immunities = [...(r.damage_immunities ?? []).map((x: any) => (typeof x === "string" ? x : x.name)), ...(r.condition_immunities ?? []).map((x: any) => x.name ?? x)];
  if (immunities.length) lines.push(`**Immunities** ${immunities.map(titleCaseWords).join(", ")}`);
  if (r.gear) lines.push(`**Gear** ${Array.isArray(r.gear) ? names(r.gear) : r.gear}`);
  const senses = Object.entries(r.senses ?? {})
    .filter(([k]) => k !== "passive_perception")
    .map(([k, v]) => `${titleCaseWords(k)} ${v}`);
  if (r.senses?.passive_perception !== undefined) senses.push(`Passive Perception ${r.senses.passive_perception}`);
  if (senses.length) lines.push(`**Senses** ${senses.join("; ")}`);
  lines.push(`**Languages** ${r.languages || "None"}`);
  lines.push(`**CR** ${fmtCr(r.challenge_rating)} (XP ${r.xp}${r.xp_in_lair ? `, or ${r.xp_in_lair} in lair` : ""}; PB ${fmtMod(r.proficiency_bonus ?? 2)})`);
  renderActionList("Traits", r.special_abilities, lines);
  renderActionList("Actions", r.actions, lines);
  renderActionList("Bonus Actions", r.bonus_actions, lines);
  renderActionList("Reactions", r.reactions, lines);
  renderActionList("Legendary Actions", r.legendary_actions, lines);
  if (r.forms?.length) lines.push("", `**Forms:** ${names(r.forms)}`);
  return lines.join("\n");
}

function renderEquipment(r: any): string {
  const lines: string[] = [`# ${r.name}`];
  lines.push(`*${names(r.equipment_categories)}*`, "");
  if (r.cost) lines.push(`- **Cost:** ${fmtCost(r.cost)}`);
  if (r.weight !== undefined) lines.push(`- **Weight:** ${fmtWeight(r.weight)}`);
  if (r.damage) {
    let d = `${r.damage.damage_dice} ${r.damage.damage_type?.name}`;
    if (r.two_handed_damage) d += ` (${r.two_handed_damage.damage_dice} ${r.two_handed_damage.damage_type?.name} two-handed)`;
    lines.push(`- **Damage:** ${d}`);
  }
  if (r.range && (r.range.long || (r.range.normal && r.range.normal > 5))) lines.push(`- **Range:** ${r.range.normal}${r.range.long ? `/${r.range.long}` : ""} ft.`);
  else if (r.range?.normal) lines.push(`- **Reach:** ${r.range.normal} ft.`);
  if (r.throw_range) lines.push(`- **Thrown Range:** ${r.throw_range.normal}/${r.throw_range.long} ft.`);
  if (r.properties?.length) lines.push(`- **Properties:** ${names(r.properties)}`);
  if (r.mastery) lines.push(`- **Mastery:** ${r.mastery.name}`);
  if (r.ammunition) lines.push(`- **Ammunition:** ${r.ammunition.name}`);
  if (r.armor_class) {
    const ac = r.armor_class;
    let s = `${ac.base}`;
    if (ac.dex_bonus) s += ac.max_bonus !== undefined ? ` + Dex modifier (max ${ac.max_bonus})` : " + Dex modifier";
    lines.push(`- **Armor Class:** ${s}`);
    if (r.str_minimum) lines.push(`- **Strength:** ${r.str_minimum}`);
    lines.push(`- **Stealth:** ${r.stealth_disadvantage ? "Disadvantage" : "—"}`);
    if (r.don_time) lines.push(`- **Don/Doff:** ${r.don_time} / ${r.doff_time}`);
  }
  if (r.ability) lines.push(`- **Ability:** ${r.ability.name}`);
  if (r.utilize?.length) lines.push(`- **Utilize:** ${r.utilize.map((u: any) => `${u.name}${u.dc ? ` (DC ${u.dc.dc_value})` : ""}`).join("; ")}`);
  if (r.craft?.length) lines.push(`- **Craft:** ${names(r.craft)}`);
  if (r.quantity) lines.push(`- **Quantity:** ${r.quantity}`);
  if (r.storage) lines.push(`- **Storage:** ${r.storage.name}`);
  if (r.contents?.length) lines.push(`- **Contents:** ${r.contents.map((c: any) => `${c.quantity}× ${c.item?.name}`).join(", ")}`);
  if (r.notes?.length) lines.push(`- **Notes:** ${r.notes.join("; ")}`);
  const desc = Array.isArray(r.description) ? r.description.join("\n") : r.description;
  if (desc) lines.push("", cleanText(desc));
  return lines.join("\n");
}

function renderMagicItem(r: any): string {
  const lines: string[] = [`# ${r.name}`];
  const desc: string[] = Array.isArray(r.desc) ? [...r.desc] : r.desc ? [String(r.desc)] : [];
  const typeLine = desc.length && desc[0].length < 80 ? desc.shift() : `${r.equipment_category?.name ?? ""} (${r.rarity?.name ?? ""})`;
  lines.push(`*${typeLine}${r.attunement ? " — requires attunement" : ""}${r["limited-to"] ? ` (${r["limited-to"]})` : ""}*`);
  if (r.rarity?.name && !String(typeLine).includes(r.rarity.name)) lines.push(`*Rarity: ${r.rarity.name}*`);
  lines.push("", desc.map(cleanText).join("\n\n"));
  if (r.variants?.length) lines.push("", `**Variants:** ${names(r.variants)}`);
  return lines.join("\n");
}

function renderOptionSet(o: any): string {
  if (!o) return "";
  if (o.desc) return o.desc;
  const opts = o.from?.options ?? [];
  const items = opts.map((x: any) => x.item?.name ?? x.of?.name ?? x.ability_score?.name ?? JSON.stringify(x)).join(", ");
  return `Choose ${o.choose}: ${items}`;
}

function renderClass(r: any, srd: SrdImpl): string {
  const lines: string[] = [`# ${r.name}`, ""];
  lines.push(`- **Primary Ability:** ${r.primary_ability?.desc ?? ""}`);
  lines.push(`- **Hit Point Die:** d${r.hit_die}`);
  lines.push(`- **Saving Throw Proficiencies:** ${names(r.saving_throws)}`);
  const profs = (r.proficiencies ?? []).filter((p: any) => !String(p.index).startsWith("saving-throw-"));
  lines.push(`- **Proficiencies:** ${names(profs)}`);
  for (const pc of r.proficiency_choices ?? []) lines.push(`- **Skill/Tool Choices:** ${renderOptionSet(pc)}`);
  for (const eq of r.starting_equipment_options ?? []) lines.push(`- **Starting Equipment:** ${eq.desc ?? renderOptionSet(eq)}`);
  if (r.multi_classing) {
    const mc = r.multi_classing;
    let pre = "";
    if (mc.prerequisite_options?.desc) pre = mc.prerequisite_options.desc;
    else if (mc.prerequisite_options) pre = (mc.prerequisite_options.from?.options ?? []).map((o: any) => `${o.ability_score?.name} ${o.minimum_score}`).join(" or ");
    else if (mc.prerequisites?.length) pre = mc.prerequisites.map((o: any) => `${o.ability_score?.name} ${o.minimum_score}`).join(" and ");
    lines.push(`- **Multiclass Prerequisite:** ${pre || "—"}; gains ${names(mc.proficiencies) || "no proficiencies"}`);
  }
  if (r.spellcasting) {
    lines.push(`- **Spellcasting Ability:** ${r.spellcasting.spellcasting_ability?.name} (from level ${r.spellcasting.level})`);
  }
  lines.push(`- **Subclasses:** ${names(r.subclasses)}`);

  const levels = srd.classLevels(r.index);
  if (levels.length) {
    lines.push("", "## Level Table", "", "| Level | PB | Features | Class Specific | Spellcasting |", "|---|---|---|---|---|");
    for (const l of levels) {
      const cs = l.class_specific
        ? Object.entries(l.class_specific).map(([k, v]) => `${k.replace(/_/g, " ")} ${typeof v === "object" && v ? Object.values(v as any).join("d") : v}`).join("; ")
        : "";
      let sc = "";
      if (l.spellcasting) {
        const slots = Object.entries(l.spellcasting)
          .filter(([k, v]) => k.startsWith("spell_slots_level_") && Number(v) > 0)
          .map(([k, v]) => `L${k.slice("spell_slots_level_".length)}:${v}`);
        const bits: string[] = [];
        if (l.spellcasting.cantrips_known) bits.push(`cantrips ${l.spellcasting.cantrips_known}`);
        if (l.spellcasting.prepared_spells) bits.push(`prepared ${l.spellcasting.prepared_spells}`);
        if (l.spellcasting.spells_known) bits.push(`known ${l.spellcasting.spells_known}`);
        if (slots.length) bits.push(`slots ${slots.join(" ")}`);
        sc = bits.join("; ");
      }
      lines.push(`| ${l.level} | ${fmtMod(l.prof_bonus)} | ${names(l.features) || "—"} | ${cs || "—"} | ${sc || "—"} |`);
    }
  }
  if (r.spellcasting?.info?.length) {
    lines.push("", "## Spellcasting");
    for (const info of r.spellcasting.info) lines.push("", `**${info.name}.** ${(info.desc ?? []).map(cleanText).join("\n")}`);
  }
  const feats = (srd.store("features").records as any[])
    .filter((f) => f.class?.index === r.index && !f.subclass)
    .sort((a, b) => (a.level?.index && b.level?.index ? levelNum(a.level.index) - levelNum(b.level.index) : 0));
  if (feats.length) {
    lines.push("", "## Features", "");
    for (const f of feats) lines.push(`- **${f.name}** (${f.level?.name ?? ""}) — index \`${f.index}\``);
    lines.push("", "Use srd_get features <index> for the full text of a feature.");
  }
  return lines.join("\n");
}

function levelNum(levelIndex: string): number {
  const m = /-(\d+)$/.exec(levelIndex);
  return m ? Number(m[1]) : 0;
}

function renderSubclass(r: any): string {
  const lines: string[] = [`# ${r.name}`, `*${r.class?.name} subclass${r.summary ? `: ${r.summary}` : ""}*`, ""];
  if (r.description) lines.push(cleanText(r.description), "");
  for (const f of r.features ?? []) lines.push(`## ${f.name} (Level ${f.level})`, "", cleanText(f.description), "");
  return lines.join("\n").trimEnd();
}

function renderTraitBlock(t: any, lines: string[], level?: number): void {
  if (!t) return;
  lines.push(`## ${t.name}${level ? ` (Level ${level})` : ""}`, "", cleanText(t.description));
  if (t.speed) lines.push(`Speed: ${t.speed}`);
  if (t.spells?.length) {
    const spells = t.spells.map((x: any) => {
      const name = x.spell?.name ?? x.name ?? "";
      const extra = [x.uses ? `${x.uses} uses` : "", x.recovery ? `regained on ${x.recovery}` : ""].filter(Boolean).join(", ");
      return extra ? `${name} (${extra})` : name;
    });
    lines.push(`Spells: ${spells.join("; ")}`);
  }
  const choices = Array.isArray(t.proficiency_choices) ? t.proficiency_choices : t.proficiency_choices ? [t.proficiency_choices] : [];
  for (const pc of choices) lines.push(`Choice: ${renderOptionSet(pc)}`);
  lines.push("");
}

function renderSpecies(r: any, srd: SrdImpl): string {
  const lines: string[] = [`# ${r.name}`];
  const size = r.size ?? r.size_options?.from?.options?.map((o: any) => o.size).join(" or ") ?? "";
  lines.push(`*${r.type ?? "Humanoid"}; Size ${size}; Speed ${r.speed} ft.*`, "");
  for (const t of r.traits ?? []) renderTraitBlock(srd.get("traits", t.index) ?? t, lines);
  if (r.subspecies?.length) {
    lines.push(`## Options`, "");
    for (const s of r.subspecies) lines.push(`- ${s.name} (subspecies \`${s.index}\`)`);
  }
  return lines.join("\n").trimEnd();
}

function renderSubspecies(r: any, srd: SrdImpl): string {
  const lines: string[] = [`# ${r.name}`, `*${r.species?.name} option${r.damage_type ? `; damage type ${r.damage_type.name}` : ""}*`, ""];
  for (const t of r.traits ?? []) renderTraitBlock(srd.get("traits", t.index) ?? t, lines, t.level);
  return lines.join("\n").trimEnd();
}

function renderBackground(r: any): string {
  const lines: string[] = [`# ${r.name}`, ""];
  lines.push(`- **Ability Scores:** ${names(r.ability_scores)} (increase one by 2 and another by 1, or all three by 1)`);
  lines.push(`- **Feat:** ${r.feat?.name}${r.feat?.note ? ` (${r.feat.note})` : ""}`);
  const skills = (r.proficiencies ?? []).filter((p: any) => String(p.index).startsWith("skill-")).map((p: any) => p.name.replace(/^Skill: /, ""));
  const tools = (r.proficiencies ?? []).filter((p: any) => !String(p.index).startsWith("skill-")).map((p: any) => p.name.replace(/^Tool: /, ""));
  lines.push(`- **Skill Proficiencies:** ${skills.join(", ")}`);
  if (tools.length) lines.push(`- **Tool Proficiency:** ${tools.join(", ")}`);
  for (const pc of r.proficiency_choices ?? []) lines.push(`- **Tool Proficiency Choice:** ${renderOptionSet(pc)}`);
  for (const eq of r.equipment_options ?? []) lines.push(`- **Equipment:** ${eq.desc ?? renderOptionSet(eq)}`);
  return lines.join("\n");
}

function renderFeat(r: any): string {
  const lines: string[] = [`# ${r.name}`];
  const bits = [`${titleCaseWords(String(r.type ?? ""))} Feat`];
  if (r.prerequisite_options?.desc) bits.push(`Prerequisite: ${r.prerequisite_options.desc}`);
  if (r.prerequisites?.minimum_level) bits.push(`Prerequisite: Level ${r.prerequisites.minimum_level}+`);
  if (r.repeatable) bits.push("Repeatable");
  lines.push(`*${bits.join("; ")}*`, "", cleanText(r.description));
  return lines.join("\n");
}

function renderSimple(r: any, subtitle?: string): string {
  const lines: string[] = [`# ${r.name}`];
  if (subtitle) lines.push(`*${subtitle}*`);
  const d = Array.isArray(r.description) ? r.description.join("\n") : r.description ?? (Array.isArray(r.desc) ? r.desc.join("\n") : r.desc);
  lines.push("", cleanText(d));
  return lines.join("\n");
}

function renderFeature(r: any): string {
  const src = r.subclass?.name ? `${r.subclass.name} (${r.class?.name})` : r.class?.name ?? "";
  return renderSimple(r, `${src} feature, ${r.level?.name ?? ""}`);
}

function renderValue(v: any, depth: number): string {
  if (v === null || v === undefined) return "";
  if (typeof v !== "object") return String(v);
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x !== "object")) return v.join(", ");
    if (v.every((x) => x && typeof x === "object" && "name" in x && Object.keys(x).filter((k) => !SKIP_KEYS.has(k) && k !== "name").length === 0)) return names(v);
    return v.map((x) => `\n${"  ".repeat(depth)}- ${renderValue(x, depth + 1)}`).join("");
  }
  const keys = Object.keys(v).filter((k) => !SKIP_KEYS.has(k));
  if (keys.length === 1 && keys[0] === "name") return v.name;
  if (v.desc && typeof v.desc === "string" && keys.length <= 4) return v.desc;
  return keys.map((k) => `${k.replace(/_/g, " ")}: ${renderValue(v[k], depth + 1)}`).join("; ");
}

function renderGeneric(r: any): string {
  const lines: string[] = [`# ${r.name ?? r.index}`, ""];
  for (const [k, v] of Object.entries(r)) {
    if (SKIP_KEYS.has(k) || k === "name" || v === undefined || v === null) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    const label = k.replace(/_/g, " ");
    const val = typeof v === "string" && v.includes("\n") ? `\n${cleanText(v)}` : renderValue(v, 1);
    lines.push(`- **${label}:** ${val}`);
  }
  return lines.join("\n");
}

function renderRules(r: RulesSection): string {
  return `# ${r.path}\n\n${r.text}`;
}

// ------------------------------------------------------------------ typed helpers

export interface ArmorInfo {
  index: string;
  name: string;
  ac: number;
  /** Max Dex bonus; undefined = unlimited (light armor). 0 for heavy armor and shields. */
  dexCap?: number;
  stealthDisadvantage: boolean;
  category: "light" | "medium" | "heavy" | "shield";
  strengthMin?: number;
  weight?: number;
}

export interface WeaponInfo {
  index: string;
  name: string;
  damage: string;
  damageType: string;
  properties: string[];
  mastery: string;
  range?: { normal: number; long?: number };
  twoHanded?: boolean;
  versatileDamage?: string;
  category: "simple" | "martial";
  type: "melee" | "ranged";
  ammunition?: string;
  weight?: number;
}

export interface SrdClass { index: string; name: string; hit_die: number; [k: string]: any }
export interface SrdSubclass { index: string; name: string; class: { index: string; name: string }; features: { name: string; level: number; description: string }[]; [k: string]: any }
export interface SrdSpecies { index: string; name: string; speed: number; traits: { index: string; name: string }[]; [k: string]: any }
export interface SrdBackground { index: string; name: string; [k: string]: any }
export interface SrdFeat { index: string; name: string; type: string; description: string; [k: string]: any }
export interface SrdSpell { index: string; name: string; level: number; [k: string]: any }

function armorInfo(r: any): ArmorInfo | undefined {
  if (!r?.armor_class) return undefined;
  const cats: string[] = (r.equipment_categories ?? []).map((c: any) => c.index);
  const category: ArmorInfo["category"] = cats.includes("shields") ? "shield" : cats.includes("heavy-armor") ? "heavy" : cats.includes("medium-armor") ? "medium" : "light";
  const ac = r.armor_class;
  let dexCap: number | undefined;
  if (!ac.dex_bonus) dexCap = 0;
  else if (ac.max_bonus !== undefined) dexCap = ac.max_bonus;
  return {
    index: r.index,
    name: r.name,
    ac: ac.base,
    dexCap,
    stealthDisadvantage: Boolean(r.stealth_disadvantage),
    category,
    strengthMin: r.str_minimum ? r.str_minimum : undefined,
    weight: r.weight,
  };
}

function weaponInfo(r: any): WeaponInfo | undefined {
  if (!r?.damage) return undefined;
  const cats: string[] = (r.equipment_categories ?? []).map((c: any) => c.index);
  const properties: string[] = (r.properties ?? []).map((p: any) => p.index);
  const type: WeaponInfo["type"] = cats.includes("ranged-weapons") ? "ranged" : "melee";
  let range: WeaponInfo["range"];
  if (type === "ranged" && r.range) range = { normal: r.range.normal, long: r.range.long };
  else if (r.throw_range) range = { normal: r.throw_range.normal, long: r.throw_range.long };
  return {
    index: r.index,
    name: r.name,
    damage: r.damage.damage_dice,
    damageType: r.damage.damage_type?.index,
    properties,
    mastery: r.mastery?.index ?? "",
    range,
    twoHanded: properties.includes("two-handed") || undefined,
    versatileDamage: r.two_handed_damage?.damage_dice,
    category: cats.includes("martial-weapons") ? "martial" : "simple",
    type,
    ammunition: r.ammunition?.index,
    weight: r.weight,
  };
}

export function getArmor(index: string, srd: Srd = loadSrd()): ArmorInfo | undefined {
  return armorInfo(srd.get("equipment", index));
}
export function getWeapon(index: string, srd: Srd = loadSrd()): WeaponInfo | undefined {
  return weaponInfo(srd.get("equipment", index));
}
export function getClass(index: string, srd: Srd = loadSrd()): SrdClass | undefined {
  return srd.get<SrdClass>("classes", index);
}
export function getSubclass(index: string, srd: Srd = loadSrd()): SrdSubclass | undefined {
  return srd.get<SrdSubclass>("subclasses", index);
}
export function getSpecies(index: string, srd: Srd = loadSrd()): SrdSpecies | undefined {
  return srd.get<SrdSpecies>("species", index);
}
export function getBackground(index: string, srd: Srd = loadSrd()): SrdBackground | undefined {
  return srd.get<SrdBackground>("backgrounds", index);
}
export function getFeat(index: string, srd: Srd = loadSrd()): SrdFeat | undefined {
  return srd.get<SrdFeat>("feats", index);
}
export function getSpell(index: string, srd: Srd = loadSrd()): SrdSpell | undefined {
  return srd.get<SrdSpell>("spells", index);
}

// ------------------------------------------------------------------ implementation

interface SearchDoc {
  kind: SrdKind;
  index: string;
  name: string;
  nameNorm: string;
  nameTokens: string[];
  body: string;
  summary: string;
}

interface KindStore {
  records: AnyRecord[];
  byIndex: Map<string, AnyRecord>;
  byName: Map<string, AnyRecord>;
  docs: SearchDoc[];
}

class SrdImpl implements Srd {
  readonly dataDir: string;
  private stores = new Map<SrdKind, KindStore>();
  private spellsByClass = new Map<string, { index: string; name: string; level: number }[]>();
  private levelsByClass = new Map<string, any[]>();
  private levelsBySubclass = new Map<string, any[]>();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    for (const kind of SRD_DATA_KINDS) {
      const file = join(dataDir, `${kind}.json`);
      if (!existsSync(file)) throw new Error(`SRD data file missing: ${file} (run \`npm run fetch-srd\`)`);
      const records = JSON.parse(readFileSync(file, "utf8")) as AnyRecord[];
      this.stores.set(kind, this.buildStore(kind, records));
    }
    this.stores.set("rules", this.buildStore("rules", loadRules(dataDir) as unknown as AnyRecord[]));

    for (const l of this.store("levels").records) {
      if (l.subclass?.index) {
        const arr = this.levelsBySubclass.get(l.subclass.index) ?? [];
        arr.push(l);
        this.levelsBySubclass.set(l.subclass.index, arr);
      } else if (l.class?.index) {
        const arr = this.levelsByClass.get(l.class.index) ?? [];
        arr.push(l);
        this.levelsByClass.set(l.class.index, arr);
      }
    }
    for (const arr of this.levelsByClass.values()) arr.sort((a, b) => a.level - b.level);
    for (const arr of this.levelsBySubclass.values()) arr.sort((a, b) => a.level - b.level);
    for (const s of this.store("spells").records) {
      for (const c of s.classes ?? []) {
        const arr = this.spellsByClass.get(c.index) ?? [];
        arr.push({ index: s.index, name: s.name, level: s.level });
        this.spellsByClass.set(c.index, arr);
      }
    }
    for (const arr of this.spellsByClass.values()) arr.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }

  store(kind: SrdKind): KindStore {
    const s = this.stores.get(kind);
    if (!s) throw new Error(`Unknown SRD kind: ${kind}`);
    return s;
  }

  private buildStore(kind: SrdKind, records: AnyRecord[]): KindStore {
    const byIndex = new Map<string, AnyRecord>();
    const byName = new Map<string, AnyRecord>();
    const docs: SearchDoc[] = [];
    for (const r of records) {
      byIndex.set(r.index, r);
      if (r.name && !byName.has(r.name.toLowerCase())) byName.set(r.name.toLowerCase(), r);
      const parts: string[] = [];
      collectText(r, parts);
      docs.push({
        kind,
        index: r.index,
        name: r.name ?? r.index,
        nameNorm: String(r.name ?? r.index).toLowerCase(),
        nameTokens: tokenize(String(r.name ?? r.index)),
        body: parts.join(" ").toLowerCase().slice(0, 6000),
        summary: summarize(kind, r),
      });
    }
    return { records, byIndex, byName, docs };
  }

  list(kind: SrdKind): { index: string; name: string }[] {
    return this.store(kind).records.map((r) => ({ index: r.index, name: r.name }));
  }

  get<T = any>(kind: SrdKind, index: string): T | undefined {
    const s = this.store(kind);
    const key = index.trim();
    let r = s.byIndex.get(key) ?? s.byIndex.get(key.toLowerCase()) ?? s.byName.get(key.toLowerCase()) ?? s.byIndex.get(slugify(key));
    if (!r && kind === "rules") {
      const slug = slugify(key.includes(">") ? key.split(">").pop()! : key);
      r = s.records.find((x) => (x as any).slug === slug) ?? s.records.find((x) => slugify((x as any).heading.replace(/\[[^\]]*\]/g, "")) === slug);
    }
    return r as T | undefined;
  }

  search(query: string, opts: { kind?: SrdKind; limit?: number } = {}): SrdHit[] {
    const limit = opts.limit ?? 10;
    const qTokens = tokenize(query);
    if (qTokens.length === 0) return [];
    const qNorm = qTokens.join(" ");
    const kinds: SrdKind[] = opts.kind ? [opts.kind] : [...SRD_KINDS];
    const hits: SrdHit[] = [];
    for (const kind of kinds) {
      for (const d of this.store(kind).docs) {
        let score = 0;
        let nameMatched = 0;
        if (d.nameTokens.join(" ") === qNorm) score += 100;
        for (const t of qTokens) {
          if (d.nameTokens.includes(t)) { score += 20; nameMatched++; continue; }
          if (d.nameTokens.some((n) => n.startsWith(t))) { score += 10; nameMatched++; continue; }
          if (t.length >= 4 && d.nameTokens.some((n) => n.length >= 4 && levenshtein(n, t, t.length >= 7 ? 2 : 1) <= (t.length >= 7 ? 2 : 1))) { score += 6; nameMatched++; continue; }
          if (d.nameNorm.includes(t)) { score += 5; nameMatched++; continue; }
          if (d.body.includes(t)) { score += 2; continue; }
          score -= 3;
        }
        if (score <= 0) continue;
        if (nameMatched === qTokens.length) score += 15;
        // Prefer records whose whole name is covered by the query ("champion"
        // the subclass over "Champion 10" the level row).
        score += 10 * (Math.min(nameMatched, d.nameTokens.length) / Math.max(1, d.nameTokens.length));
        score += 5 / (1 + Math.abs(d.nameTokens.length - qTokens.length));
        // Secondary kinds rarely are what a player or DM is asking for.
        if (!opts.kind && (kind === "levels" || kind === "proficiencies" || kind === "equipment-categories")) score -= 6;
        hits.push({ kind, index: d.index, name: d.name, score: Math.round(score * 100) / 100, summary: d.summary });
      }
    }
    hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return hits.slice(0, limit);
  }

  render(kind: SrdKind, index: string): string | undefined {
    const r = this.get<any>(kind, index);
    if (!r) return undefined;
    switch (kind) {
      case "spells": return renderSpell(r);
      case "monsters": return renderMonster(r);
      case "equipment": return renderEquipment(r);
      case "magic-items": return renderMagicItem(r);
      case "classes": return renderClass(r, this);
      case "subclasses": return renderSubclass(r);
      case "species": return renderSpecies(r, this);
      case "subspecies": return renderSubspecies(r, this);
      case "backgrounds": return renderBackground(r);
      case "feats": return renderFeat(r);
      case "features": return renderFeature(r);
      case "traits": return renderSimple(r, `Species trait: ${names(r.species) || names(r.subspecies)}`);
      case "conditions": return renderSimple(r, "Condition");
      case "weapon-mastery-properties": return renderSimple(r, "Weapon Mastery Property");
      case "weapon-properties": return renderSimple(r, "Weapon Property");
      case "skills": return renderSimple(r, `${r.ability_score?.name} skill`);
      case "poisons": return renderSimple(r, `${titleCaseWords(String(r.type))} poison, ${fmtCost(r.cost)} per dose`);
      case "damage-types":
      case "magic-schools":
      case "alignments": return renderSimple(r, r.abbreviation);
      case "rules": return renderRules(r as RulesSection);
      default: return renderGeneric(r);
    }
  }

  classLevels(classIndex: string): any[] {
    return this.levelsByClass.get(classIndex) ?? [];
  }

  subclassLevels(subclassIndex: string): any[] {
    return this.levelsBySubclass.get(subclassIndex) ?? [];
  }

  classSpellList(classIndex: string): { index: string; name: string; level: number }[] {
    return this.spellsByClass.get(classIndex) ?? [];
  }

  rulesSection(query: string, limit = 5): { title: string; text: string }[] {
    const sections = this.store("rules").records as unknown as RulesSection[];
    const q = query.trim();
    const scored: { s: RulesSection; score: number }[] = [];
    if (q.includes(">")) {
      // Path query: every segment must match a path part (fuzzy, in order).
      const segs = q.split(">").map((x) => tokenize(x).join(" ")).filter(Boolean);
      for (const s of sections) {
        const parts = s.path.split(">").map((x) => tokenize(x.replace(/\[[^\]]*\]/g, "")).join(" "));
        let pi = 0;
        let ok = true;
        for (const seg of segs) {
          while (pi < parts.length && !(parts[pi] === seg || parts[pi].startsWith(seg) || parts[pi].includes(seg))) pi++;
          if (pi >= parts.length) { ok = false; break; }
          pi++;
        }
        if (ok) scored.push({ s, score: 100 - s.path.length / 10 });
      }
      if (scored.length) {
        scored.sort((a, b) => b.score - a.score);
        return scored.slice(0, limit).map(({ s }) => ({ title: s.path, text: s.text }));
      }
    }
    // Plain query (or a path query with no exact path match): rank by the last
    // segment and boost sections whose path mentions the other segments.
    const segments = q.includes(">") ? q.split(">").map((x) => x.trim()).filter(Boolean) : [q];
    const qTokens = tokenize(segments[segments.length - 1]);
    if (qTokens.length === 0) return [];
    const qNorm = qTokens.join(" ");
    const contextTokens = segments.slice(0, -1).flatMap(tokenize);
    for (const s of sections) {
      const headTokens = tokenize(s.heading.replace(/\[[^\]]*\]/g, ""));
      const headNorm = headTokens.join(" ");
      const pathTokens = tokenize(s.path);
      const body = s.text.toLowerCase();
      let score = 0;
      for (const t of contextTokens) if (pathTokens.includes(t)) score += 4;
      if (headNorm === qNorm) score += 100;
      else if (headNorm.startsWith(qNorm)) score += 50;
      let matched = 0;
      for (const t of qTokens) {
        if (headTokens.includes(t)) { score += 20; matched++; continue; }
        if (headTokens.some((h) => h.startsWith(t) || (t.length >= 5 && h.startsWith(t.slice(0, 5))))) { score += 10; matched++; continue; }
        if (pathTokens.includes(t)) { score += 5; matched++; continue; }
        const re = new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "g");
        const count = (body.match(re) ?? []).length;
        if (count > 0) { score += Math.min(8, 1 + count); matched++; continue; }
      }
      if (matched === 0) continue;
      if (matched === qTokens.length) score += 10;
      // Prefer glossary entries and tighter sections for term lookups.
      if (s.chapter === "Rules Glossary" && s.level === 3) score += 8;
      if (s.level === 3) score += 3;
      scored.push({ s, score });
    }
    scored.sort((a, b) => b.score - a.score || a.s.text.length - b.s.text.length);
    return scored.slice(0, limit).map(({ s }) => ({ title: s.path, text: s.text }));
  }
}

function loadRules(dataDir: string): RulesSection[] {
  const indexFile = join(dataDir, "rules", "index.json");
  if (!existsSync(indexFile)) return [];
  const idx = JSON.parse(readFileSync(indexFile, "utf8")) as { sections: Omit<RulesSection, "index" | "name" | "text">[] };
  const files = new Map<string, string[]>();
  const out: RulesSection[] = [];
  for (const s of idx.sections) {
    let lines = files.get(s.file);
    if (!lines) {
      lines = readFileSync(join(dataDir, "rules", s.file), "utf8").split("\n");
      files.set(s.file, lines);
    }
    const text = lines.slice(s.startLine, Math.max(s.startLine, s.endLine - 1)).join("\n").trim();
    out.push({ ...s, index: `${slugify(s.chapter)}/${s.slug}`, name: s.heading, text });
  }
  return out;
}

const cache = new Map<string, Srd>();

/** Resolve the default data directory relative to this module (works from src/ and dist/). */
export function defaultSrdDataDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "..", "data", "srd", "2024");
}

/** Load (synchronously) and memoize the SRD for a data directory. */
export function loadSrd(dataDir: string = defaultSrdDataDir()): Srd {
  const key = resolve(dataDir);
  let srd = cache.get(key);
  if (!srd) {
    srd = new SrdImpl(key);
    cache.set(key, srd);
  }
  return srd;
}
