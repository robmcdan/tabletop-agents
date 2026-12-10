/**
 * Short and Long Rests (2024 Rules Glossary).
 */
import type { CharacterSheet } from "./schema.js";
import { abilityMod } from "./derive.js";
import { cloneSheet, validateSheet } from "./resources.js";

export interface ShortRestOptions {
  /** How many hit dice to spend; defaults to 0 (resting without spending dice) */
  hitDiceToSpend?: number;
  rng?: () => number;
}

export interface ShortRestResult {
  sheet: CharacterSheet;
  hpRegained: number;
  /** Each die spent: size and the roll (before Con) */
  diceSpent: { die: number; roll: number; healed: number }[];
  featuresRestored: string[];
  pactSlotsRestored: number;
  message: string;
}

/**
 * Spend hit dice (d + Con mod each, minimum 1 HP), recharge short-rest
 * features and Warlock Pact Magic slots. Stops spending dice once HP is full.
 */
export function shortRest(sheet: CharacterSheet, opts: ShortRestOptions = {}): ShortRestResult {
  if (sheet.hp.current < 1) throw new Error(`${sheet.name} must have at least 1 HP to start a rest.`);
  const s = cloneSheet(sheet);
  const rng = opts.rng ?? Math.random;
  const con = abilityMod(s.abilities.con);
  const want = Math.max(0, Math.floor(opts.hitDiceToSpend ?? 0));
  const diceSpent: ShortRestResult["diceSpent"] = [];
  let hpRegained = 0;
  for (let i = 0; i < want; i++) {
    if (s.hp.current >= s.hp.max) break;
    const pool = s.hitDice.filter((h) => h.used < h.total).sort((a, b) => b.die - a.die);
    if (pool.length === 0) {
      if (i === 0) throw new Error(`${s.name} has no hit dice remaining.`);
      break;
    }
    const hd = pool[0];
    hd.used++;
    const r = 1 + Math.floor(rng() * hd.die);
    const healed = Math.min(s.hp.max - s.hp.current, Math.max(1, r + con));
    s.hp.current += healed;
    hpRegained += healed;
    diceSpent.push({ die: hd.die, roll: r, healed });
  }
  const featuresRestored: string[] = [];
  for (const f of s.features) {
    if (f.uses && f.uses.recharge === "short_rest" && f.uses.used > 0) {
      f.uses.used = 0;
      featuresRestored.push(f.name);
    }
  }
  let pactSlotsRestored = 0;
  if (s.spellcasting?.pactSlots && s.spellcasting.pactSlots.used > 0) {
    pactSlotsRestored = s.spellcasting.pactSlots.used;
    s.spellcasting.pactSlots.used = 0;
  }
  const bits = [`${s.name} finishes a Short Rest`];
  if (diceSpent.length) {
    bits.push(`spends ${diceSpent.length} hit dice (${diceSpent.map((d) => `d${d.die}: ${d.roll}${con ? (con > 0 ? `+${con}` : `${con}`) : ""}`).join(", ")}) regaining ${hpRegained} HP`);
  }
  bits.push(`HP ${s.hp.current}/${s.hp.max}`);
  const remaining = s.hitDice.map((h) => `${h.total - h.used}/${h.total} d${h.die}`).join(", ");
  bits.push(`hit dice left ${remaining || "none"}`);
  if (featuresRestored.length) bits.push(`restored: ${featuresRestored.join(", ")}`);
  if (pactSlotsRestored) bits.push(`pact slots restored`);
  return {
    sheet: validateSheet(s), hpRegained, diceSpent, featuresRestored, pactSlotsRestored,
    message: bits.join("; ") + ".",
  };
}

export interface LongRestResult {
  sheet: CharacterSheet;
  hpRegained: number;
  hitDiceRegained: number;
  featuresRestored: string[];
  exhaustionRemoved: boolean;
  tempHpLost: number;
  message: string;
}

/**
 * Regain all HP and all spent Hit Dice (2024), all spell slots (including
 * Pact Magic), features that recharge on a short rest, long rest or at dawn;
 * reduce Exhaustion by 1; temporary HP end; death saves reset.
 */
export function longRest(sheet: CharacterSheet): LongRestResult {
  if (sheet.hp.current < 1) throw new Error(`${sheet.name} must have at least 1 HP to start a rest.`);
  const s = cloneSheet(sheet);
  const hpRegained = s.hp.max - s.hp.current;
  s.hp.current = s.hp.max;
  const tempHpLost = s.hp.temp;
  s.hp.temp = 0;
  let hitDiceRegained = 0;
  for (const hd of s.hitDice) {
    hitDiceRegained += hd.used;
    hd.used = 0;
  }
  if (s.spellcasting) {
    for (const slot of Object.values(s.spellcasting.slots)) slot.used = 0;
    if (s.spellcasting.pactSlots) s.spellcasting.pactSlots.used = 0;
    s.spellcasting.concentratingOn = undefined;
  }
  const featuresRestored: string[] = [];
  for (const f of s.features) {
    if (f.uses && f.uses.recharge !== "none" && f.uses.used > 0) {
      f.uses.used = 0;
      featuresRestored.push(f.name);
    }
  }
  const exhaustionRemoved = s.exhaustion > 0;
  if (exhaustionRemoved) s.exhaustion -= 1;
  s.deathSaves = { successes: 0, failures: 0 };
  s.conditions = s.conditions.filter((c) => c !== "unconscious");
  const bits = [`${s.name} finishes a Long Rest`, `HP ${s.hp.current}/${s.hp.max}`, `all hit dice and spell slots restored`];
  if (featuresRestored.length) bits.push(`restored: ${featuresRestored.join(", ")}`);
  if (tempHpLost) bits.push(`${tempHpLost} temp HP expire`);
  if (exhaustionRemoved) bits.push(`exhaustion reduced to ${s.exhaustion}`);
  return {
    sheet: validateSheet(s), hpRegained, hitDiceRegained, featuresRestored, exhaustionRemoved, tempHpLost,
    message: bits.join("; ") + ".",
  };
}
