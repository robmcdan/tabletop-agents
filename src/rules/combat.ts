/**
 * Combat resolution helpers (2024 rules): attack rolls, damage rolls with
 * resistance/vulnerability/immunity, HP changes, death saves, conditions.
 */
import { parseDice, roll, type RollResult } from "./dice.js";
import type { CharacterSheet, Condition } from "./schema.js";
import { cloneSheet, validateSheet } from "./resources.js";

export interface AttackRollInput {
  bonus: number;
  advantage?: boolean;
  disadvantage?: boolean;
  targetAc?: number;
  rng?: () => number;
}

export interface AttackRollResult {
  roll: RollResult;
  natural: number;
  total: number;
  /** Undefined when no targetAc was given and the roll is not a natural 1 or 20 */
  hit?: boolean;
  critical: boolean;
  outcome: "critical hit" | "hit" | "miss" | "automatic miss" | "unresolved";
}

/** Nat 20 always hits and is a Critical Hit; nat 1 always misses. */
export function attackRoll(input: AttackRollInput): AttackRollResult {
  const expr = input.bonus === 0 ? "1d20" : `1d20${input.bonus > 0 ? "+" : ""}${input.bonus}`;
  const r = roll(expr, { advantage: input.advantage, disadvantage: input.disadvantage, rng: input.rng });
  const natural = r.natural ?? 0;
  const critical = natural === 20;
  let hit: boolean | undefined;
  let outcome: AttackRollResult["outcome"];
  if (critical) { hit = true; outcome = "critical hit"; }
  else if (natural === 1) { hit = false; outcome = "automatic miss"; }
  else if (input.targetAc !== undefined) {
    hit = r.total >= input.targetAc;
    outcome = hit ? "hit" : "miss";
  } else {
    outcome = "unresolved";
  }
  return { roll: r, natural, total: r.total, hit, critical, outcome };
}

export interface DamageOptions {
  critical?: boolean;
  resistance?: boolean;
  vulnerability?: boolean;
  immunity?: boolean;
  rng?: () => number;
}

export interface DamageResult {
  roll: RollResult;
  /** Total before resistance/vulnerability/immunity */
  base: number;
  /** Final damage after all adjustments (never negative) */
  total: number;
  /** Expression actually rolled (dice doubled on a critical) */
  expr: string;
  applied: string[];
}

/**
 * Critical hits roll the damage dice twice (modifiers unchanged). Then, per
 * the 2024 order of application: resistance halves (round down), then
 * vulnerability doubles; immunity reduces the damage to 0.
 */
export function rollDamage(expr: string, opts: DamageOptions = {}): DamageResult {
  const parsed = parseDice(expr);
  if (opts.critical) {
    for (const t of parsed.terms) {
      t.count *= 2;
      if (t.keep) t.keep.n *= 2;
    }
  }
  const r = roll(parsed, { rng: opts.rng });
  const base = Math.max(0, r.total);
  let total = base;
  const applied: string[] = [];
  if (opts.critical) applied.push("critical (dice doubled)");
  if (opts.immunity) {
    total = 0;
    applied.push("immune");
  } else {
    if (opts.resistance) { total = Math.floor(total / 2); applied.push("resistance (halved)"); }
    if (opts.vulnerability) { total *= 2; applied.push("vulnerability (doubled)"); }
  }
  const critExpr = parsed.terms.map((t, i) => {
    const sign = t.sign < 0 ? "-" : (i === 0 ? "" : "+");
    const keep = t.keep ? `${t.keep.mode}${t.keep.n}` : "";
    return `${sign}${t.count}d${t.die}${keep}`;
  }).join("") + (parsed.modifier ? (parsed.modifier > 0 ? `+${parsed.modifier}` : `${parsed.modifier}`) : "");
  return { roll: r, base, total, expr: opts.critical ? critExpr : parsed.expr, applied };
}

export interface ApplyDamageResult {
  sheet: CharacterSheet;
  tempLost: number;
  hpLost: number;
  /** Dropped to 0 HP during this damage */
  droppedToZero: boolean;
  /** Died from massive damage or death save failures */
  dead: boolean;
  /** Death save failures added while at 0 HP */
  deathSaveFailures: number;
  message: string;
}

/**
 * Temp HP absorbs first. Dropping to 0 gives the Unconscious condition and
 * resets death saves. If damage remaining after reaching 0 equals or exceeds
 * max HP, the character dies. Damage taken while already at 0 HP adds a death
 * save failure (two on a critical hit), and kills if it equals or exceeds max HP.
 */
export function applyDamage(
  sheet: CharacterSheet,
  amount: number,
  opts: { type?: string; critical?: boolean } = {},
): ApplyDamageResult {
  if (!Number.isInteger(amount) || amount < 0) throw new Error(`Damage must be a non-negative integer, got ${amount}.`);
  const s = cloneSheet(sheet);
  const typeTag = opts.type ? ` ${opts.type}` : "";
  const result: ApplyDamageResult = {
    sheet: s, tempLost: 0, hpLost: 0, droppedToZero: false, dead: false, deathSaveFailures: 0, message: "",
  };
  if (amount === 0) {
    result.message = `${s.name} takes no damage.`;
    return result;
  }

  // Already at 0 HP: damage causes death save failures instead of HP loss.
  if (s.hp.current <= 0) {
    if (amount >= s.hp.max) {
      result.dead = true;
      s.deathSaves.failures = 3;
      result.message = `${s.name} takes ${amount}${typeTag} damage at 0 HP, equal to or exceeding max HP ${s.hp.max}: ${s.name} dies.`;
    } else {
      const fails = opts.critical ? 2 : 1;
      result.deathSaveFailures = fails;
      s.deathSaves.failures = Math.min(3, s.deathSaves.failures + fails);
      if (s.deathSaves.failures >= 3) {
        result.dead = true;
        result.message = `${s.name} takes ${amount}${typeTag} damage at 0 HP: ${fails} death save failure(s), reaching 3. ${s.name} dies.`;
      } else {
        result.message = `${s.name} takes ${amount}${typeTag} damage at 0 HP: ${fails} death save failure(s) (${s.deathSaves.successes} successes, ${s.deathSaves.failures} failures).`;
      }
    }
    if (!s.conditions.includes("unconscious")) s.conditions.push("unconscious");
    result.sheet = validateSheet(s);
    return result;
  }

  let remaining = amount;
  if (s.hp.temp > 0) {
    result.tempLost = Math.min(s.hp.temp, remaining);
    s.hp.temp -= result.tempLost;
    remaining -= result.tempLost;
  }
  const before = s.hp.current;
  result.hpLost = Math.min(before, remaining);
  const overflow = remaining - result.hpLost;
  s.hp.current = before - result.hpLost;

  const bits: string[] = [`${s.name} takes ${amount}${typeTag} damage`];
  if (result.tempLost) bits.push(`${result.tempLost} absorbed by temp HP`);
  if (s.hp.current <= 0) {
    s.hp.current = 0;
    result.droppedToZero = true;
    s.deathSaves = { successes: 0, failures: 0 };
    if (!s.conditions.includes("unconscious")) s.conditions.push("unconscious");
    if (s.spellcasting?.concentratingOn) s.spellcasting.concentratingOn = undefined;
    if (overflow >= s.hp.max) {
      result.dead = true;
      s.deathSaves.failures = 3;
      bits.push(`drops to 0 HP with ${overflow} damage left over (>= max HP ${s.hp.max}): DEAD`);
    } else {
      bits.push(`drops to 0 HP and falls Unconscious (death saves reset)`);
    }
  } else {
    bits.push(`HP ${s.hp.current}/${s.hp.max}${s.hp.temp ? ` (+${s.hp.temp} temp)` : ""}`);
    if (s.hp.current <= Math.floor(s.hp.max / 2)) bits.push("Bloodied");
  }
  result.message = bits.join("; ") + ".";
  result.sheet = validateSheet(s);
  return result;
}

export function isDead(sheet: CharacterSheet): boolean {
  return sheet.hp.current <= 0 && sheet.deathSaves.failures >= 3;
}

export interface HealResult {
  sheet: CharacterSheet;
  healed: number;
  regainedConsciousness: boolean;
  message: string;
}

/** Healing can't exceed max HP. Going above 0 ends Unconscious and resets death saves. */
export function heal(sheet: CharacterSheet, amount: number): HealResult {
  if (!Number.isInteger(amount) || amount < 0) throw new Error(`Healing must be a non-negative integer, got ${amount}.`);
  if (isDead(sheet)) throw new Error(`${sheet.name} is dead; healing has no effect. Use update_character to revive them if a spell or ruling allows.`);
  const s = cloneSheet(sheet);
  const before = s.hp.current;
  s.hp.current = Math.min(s.hp.max, Math.max(0, before) + amount);
  const healed = s.hp.current - Math.max(0, before);
  let regained = false;
  if (before <= 0 && s.hp.current > 0) {
    regained = true;
    s.deathSaves = { successes: 0, failures: 0 };
    s.conditions = s.conditions.filter((c) => c !== "unconscious");
  }
  const message = `${s.name} regains ${healed} HP: HP ${s.hp.current}/${s.hp.max}${s.hp.temp ? ` (+${s.hp.temp} temp)` : ""}${regained ? ". Regains consciousness (now Prone); death saves reset" : ""}.`;
  return { sheet: validateSheet(s), healed, regainedConsciousness: regained, message };
}

/** Temp HP don't stack: keep the higher of the current and new amounts. */
export function addTempHp(sheet: CharacterSheet, amount: number): { sheet: CharacterSheet; message: string } {
  if (!Number.isInteger(amount) || amount < 0) throw new Error(`Temp HP must be a non-negative integer, got ${amount}.`);
  const s = cloneSheet(sheet);
  if (amount > s.hp.temp) {
    const prev = s.hp.temp;
    s.hp.temp = amount;
    return { sheet: validateSheet(s), message: `${s.name} gains ${amount} temp HP${prev ? ` (replacing ${prev})` : ""}: HP ${s.hp.current}/${s.hp.max} (+${s.hp.temp} temp).` };
  }
  return { sheet: s, message: `${s.name} keeps the existing ${s.hp.temp} temp HP (new amount ${amount} is not higher).` };
}

export interface DeathSaveResult {
  sheet: CharacterSheet;
  roll: number;
  outcome: "success" | "failure" | "critical success" | "critical failure";
  stable: boolean;
  dead: boolean;
  message: string;
}

/** 2024 death save: 10+ succeeds; 1 = two failures; 20 = regain 1 HP; 3 successes = Stable. */
export function deathSave(sheet: CharacterSheet, rollValue: number): DeathSaveResult {
  if (!Number.isInteger(rollValue) || rollValue < 1 || rollValue > 20) throw new Error(`Death save roll must be 1-20, got ${rollValue}.`);
  if (sheet.hp.current > 0) throw new Error(`${sheet.name} has ${sheet.hp.current} HP and does not need a death save.`);
  if (isDead(sheet)) throw new Error(`${sheet.name} is already dead.`);
  const s = cloneSheet(sheet);
  let outcome: DeathSaveResult["outcome"];
  let stable = false;
  let dead = false;
  let message: string;
  if (rollValue === 20) {
    outcome = "critical success";
    s.hp.current = 1;
    s.deathSaves = { successes: 0, failures: 0 };
    s.conditions = s.conditions.filter((c) => c !== "unconscious");
    message = `${s.name} rolls a natural 20 on the death save: regains 1 HP and consciousness (Prone).`;
  } else if (rollValue === 1) {
    outcome = "critical failure";
    s.deathSaves.failures = Math.min(3, s.deathSaves.failures + 2);
    message = `${s.name} rolls a natural 1 on the death save: two failures`;
  } else if (rollValue >= 10) {
    outcome = "success";
    s.deathSaves.successes = Math.min(3, s.deathSaves.successes + 1);
    message = `${s.name} rolls ${rollValue} on the death save: success`;
  } else {
    outcome = "failure";
    s.deathSaves.failures = Math.min(3, s.deathSaves.failures + 1);
    message = `${s.name} rolls ${rollValue} on the death save: failure`;
  }
  if (rollValue !== 20) {
    if (s.deathSaves.failures >= 3) {
      dead = true;
      message += `. Three failures: ${s.name} dies.`;
    } else if (s.deathSaves.successes >= 3) {
      stable = true;
      s.deathSaves = { successes: 0, failures: 0 };
      message += `. Three successes: ${s.name} is Stable (still Unconscious at 0 HP; regains 1 HP after 1d4 hours if not healed).`;
    } else {
      message += ` (${s.deathSaves.successes} successes, ${s.deathSaves.failures} failures).`;
    }
  }
  return { sheet: validateSheet(s), roll: rollValue, outcome, stable, dead, message };
}

const CONDITION_TEXT: Record<Condition | "exhaustion", string> = {
  blinded: "Can't see; automatically fail ability checks that require sight. Attack rolls against you have Advantage; your attack rolls have Disadvantage.",
  charmed: "Can't attack the charmer or target them with damaging abilities or magical effects. The charmer has Advantage on ability checks to interact with you socially.",
  deafened: "Can't hear; automatically fail ability checks that require hearing.",
  frightened: "Disadvantage on ability checks and attack rolls while the source of fear is within line of sight. Can't willingly move closer to the source of fear.",
  grappled: "Speed 0 and can't increase. Disadvantage on attack rolls against any target other than the grappler. The grappler can drag or carry you when it moves (each foot costs it 1 extra foot unless you are Tiny or two or more sizes smaller).",
  incapacitated: "Can't take any action, Bonus Action, or Reaction. Concentration is broken. Can't speak. If Incapacitated when rolling Initiative, Disadvantage on the roll.",
  invisible: "Advantage on Initiative if Invisible when rolling it. Not affected by effects that require the target to be seen unless the effect's creator can see you; equipment is concealed too. Attack rolls against you have Disadvantage and yours have Advantage, unless the creature can somehow see you.",
  paralyzed: "Incapacitated. Speed 0 and can't increase. Automatically fail Strength and Dexterity saves. Attack rolls against you have Advantage. Any hit from an attacker within 5 feet is a Critical Hit.",
  petrified: "Turned to inanimate substance (usually stone) along with nonmagical gear; weight x10; stop aging. Incapacitated. Speed 0. Attack rolls against you have Advantage. Automatically fail Str and Dex saves. Resistance to all damage. Immunity to the Poisoned condition.",
  poisoned: "Disadvantage on attack rolls and ability checks.",
  prone: "Only movement options are crawling or spending half your Speed (round down) to stand (can't stand if Speed is 0). Disadvantage on attack rolls. Attack rolls against you have Advantage if the attacker is within 5 feet, otherwise Disadvantage.",
  restrained: "Speed 0 and can't increase. Attack rolls against you have Advantage; your attack rolls have Disadvantage. Disadvantage on Dexterity saves.",
  stunned: "Incapacitated. Automatically fail Strength and Dexterity saves. Attack rolls against you have Advantage.",
  unconscious: "Incapacitated and Prone (remain Prone when it ends); drop whatever you're holding. Speed 0. Attack rolls against you have Advantage. Automatically fail Str and Dex saves. Any hit from an attacker within 5 feet is a Critical Hit. Unaware of surroundings.",
  exhaustion: "Cumulative levels (die at level 6). Every D20 Test is reduced by 2 x your Exhaustion level. Speed reduced by 5 feet x your Exhaustion level. Finishing a Long Rest removes 1 level.",
};

/** Short 2024 Rules Glossary text for a condition (or "exhaustion"). */
export function conditionEffects(condition: string): string {
  const key = condition.trim().toLowerCase() as keyof typeof CONDITION_TEXT;
  const text = CONDITION_TEXT[key];
  if (!text) throw new Error(`Unknown condition "${condition}". Valid: ${Object.keys(CONDITION_TEXT).join(", ")}.`);
  return text;
}

export const CONDITION_NAMES = Object.keys(CONDITION_TEXT) as (Condition | "exhaustion")[];
