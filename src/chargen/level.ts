/**
 * Level progression helpers: ability score generation, background bonuses,
 * ASIs, hit points, spell slots, and spell selection against the 2024 class
 * tables in levels.json.
 */
import type { Srd } from "../srd/index.js";
import type { AbilityName } from "../rules/schema.js";
import { classSpells, spellExists, type Rec } from "./srd.js";
import { ABILITIES, CLASS_PRIORITY, POINT_BUY_SPREAD, POINT_COSTS, STANDARD_ARRAY, type Loadout } from "./tables.js";

export type Scores = Record<AbilityName, number>;

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function profBonus(level: number): number {
  return Math.ceil(level / 4) + 1;
}

export function priorityFor(cls: string): AbilityName[] {
  return CLASS_PRIORITY[cls] ?? CLASS_PRIORITY.fighter;
}

function assignByPriority(values: number[], priority: AbilityName[]): Scores {
  const sorted = [...values].sort((a, b) => b - a);
  const out = { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } as Scores;
  priority.forEach((ab, i) => {
    out[ab] = sorted[i] ?? 8;
  });
  return out;
}

export function rollStat(rng: () => number): number {
  const dice = [0, 0, 0, 0].map(() => 1 + Math.floor(rng() * 6));
  dice.sort((a, b) => a - b);
  return dice[1] + dice[2] + dice[3];
}

/** Base scores before background bonuses. */
export function baseAbilityScores(method: "standard" | "pointbuy" | "roll", cls: string, rng: () => number): Scores {
  const priority = priorityFor(cls);
  if (method === "roll") return assignByPriority([0, 1, 2, 3, 4, 5].map(() => rollStat(rng)), priority);
  if (method === "pointbuy") return assignByPriority(POINT_BUY_SPREAD, priority);
  return assignByPriority(STANDARD_ARRAY, priority);
}

export function pointBuyCost(scores: Scores | number[]): number {
  const vals = Array.isArray(scores) ? scores : ABILITIES.map((a) => scores[a]);
  return vals.reduce((sum, v) => sum + (POINT_COSTS[v] ?? Number.NaN), 0);
}

export interface BonusResult {
  scores: Scores;
  bonuses: Partial<Record<AbilityName, number>>;
}

/**
 * Background ability bonus: +2 to the listed ability the class values most and
 * +1 to the next, or +1/+1/+1 when the +2 would be wasted past 20.
 */
export function applyBackgroundBonus(scores: Scores, listed: AbilityName[], cls: string): BonusResult {
  const priority = priorityFor(cls);
  const ranked = [...listed].sort((a, b) => priority.indexOf(a) - priority.indexOf(b));
  const out = { ...scores };
  const bonuses: Partial<Record<AbilityName, number>> = {};
  const [first, second, third] = ranked;
  if (first && out[first] + 2 <= 20 && second) {
    out[first] += 2;
    bonuses[first] = 2;
    out[second] += 1;
    bonuses[second] = 1;
  } else {
    for (const ab of [first, second, third]) {
      if (ab && out[ab] < 20) {
        out[ab] += 1;
        bonuses[ab] = 1;
      }
    }
  }
  return { scores: out, bonuses };
}

export interface AsiResult {
  scores: Scores;
  note: string;
}

/** Ability Score Improvement: +2 to the first priority ability that can take it, else +1/+1. */
export function applyAsi(scores: Scores, cls: string): AsiResult {
  const priority = priorityFor(cls);
  const out = { ...scores };
  for (const ab of priority) {
    if (out[ab] <= 18) {
      out[ab] += 2;
      return { scores: out, note: `+2 ${abilityLabel(ab)}` };
    }
    if (out[ab] === 19) {
      // Finish the primary at 20 and spend the other point down the priority list.
      out[ab] += 1;
      const second = priority.find((o) => o !== ab && out[o] < 20);
      if (second) out[second] += 1;
      return { scores: out, note: `+1 ${abilityLabel(ab)}${second ? `, +1 ${abilityLabel(second)}` : ""}` };
    }
  }
  const picks = priority.filter((ab) => out[ab] < 20).slice(0, 2);
  for (const ab of picks) out[ab] += 1;
  return { scores: out, note: picks.length ? picks.map((ab) => `+1 ${abilityLabel(ab)}`).join(", ") : "no eligible ability (all at 20)" };
}

export function abilityLabel(ab: AbilityName): string {
  return { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" }[ab];
}

/** Level 1: max die + Con; each further level: average rounded up + Con; plus flat per-level bonuses (e.g. Dwarven Toughness). */
export function hitPointsFor(die: number, level: number, conMod: number, perLevelBonus = 0): number {
  const perLevel = Math.floor(die / 2) + 1;
  const total = die + perLevel * (level - 1) + (conMod + perLevelBonus) * level;
  return Math.max(1, total);
}

export interface SlotInfo {
  slots: Record<string, { max: number; used: number }>;
  pactSlots?: { level: number; max: number; used: number };
  maxLevel: number;
  cantrips: number;
  prepared: number;
}

export function slotsFromRow(row: Rec | undefined, pact: boolean): SlotInfo {
  const sc = row?.spellcasting ?? {};
  const slots: Record<string, { max: number; used: number }> = {};
  let maxLevel = 0;
  let pactSlots: SlotInfo["pactSlots"];
  for (let lv = 1; lv <= 9; lv++) {
    const n = Number(sc[`spell_slots_level_${lv}`] ?? 0);
    if (n > 0) {
      maxLevel = lv;
      if (pact) pactSlots = { level: lv, max: n, used: 0 };
      else slots[String(lv)] = { max: n, used: 0 };
    }
  }
  return { slots, pactSlots, maxLevel, cantrips: Number(sc.cantrips_known ?? 0), prepared: Number(sc.prepared_spells ?? 0) };
}

/** Choose `count` cantrips from the loadout (then any class cantrip) that exist in the SRD. */
export function chooseCantrips(srd: Srd, cls: string, loadout: Loadout | undefined, count: number, exclude: Set<string>, rng: () => number): string[] {
  const list = classSpells(srd, cls).filter((s) => s.level === 0).map((s) => s.index as string);
  const have = new Set(list);
  const out: string[] = [];
  for (const c of loadout?.cantrips ?? []) {
    if (out.length >= count) break;
    if (have.has(c) && !exclude.has(c) && !out.includes(c)) out.push(c);
  }
  const rest = list.filter((c) => !exclude.has(c) && !out.includes(c));
  while (out.length < count && rest.length) out.push(rest.splice(Math.floor(rng() * rest.length), 1)[0]);
  return out;
}

/**
 * Choose `count` leveled spells of level <= maxLevel, round-robin from the
 * highest level down so a level 5 caster carries a spread rather than nine
 * level 1 spells. Preferences come from the loadout; gaps fill from the class
 * list deterministically.
 */
export function chooseSpells(srd: Srd, cls: string, loadout: Loadout | undefined, count: number, maxLevel: number, exclude: Set<string>, rng: () => number): string[] {
  if (count <= 0 || maxLevel <= 0) return [];
  const byLevel = new Map<number, string[]>();
  const all = classSpells(srd, cls).filter((s) => s.level >= 1 && s.level <= maxLevel);
  for (const s of all) {
    const arr = byLevel.get(s.level) ?? [];
    arr.push(s.index);
    byLevel.set(s.level, arr);
  }
  const queues = new Map<number, string[]>();
  for (let lv = 1; lv <= maxLevel; lv++) {
    const available = new Set(byLevel.get(lv) ?? []);
    const prefs = (loadout?.spells[lv] ?? []).filter((s) => available.has(s) && !exclude.has(s));
    const rest = [...available].filter((s) => !prefs.includes(s) && !exclude.has(s)).sort();
    // Shuffle the non-preferred tail deterministically so filler varies between characters.
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    queues.set(lv, [...prefs, ...rest]);
  }
  const out: string[] = [];
  let guard = 0;
  while (out.length < count && guard++ < 200) {
    let took = false;
    for (let lv = maxLevel; lv >= 1 && out.length < count; lv--) {
      const q = queues.get(lv);
      const next = q?.shift();
      if (next) {
        out.push(next);
        took = true;
      }
    }
    if (!took) break;
  }
  return out;
}

export function keepExisting(srd: Srd, spells: string[]): string[] {
  return spells.filter((s) => spellExists(srd, s));
}
