/**
 * Experience thresholds and level advancement (2024 Character Advancement table).
 */
import type { AbilityName, CharacterSheet, Feature } from "./schema.js";
import { abilityMod, expectedSlots } from "./derive.js";
import { cloneSheet, validateSheet } from "./resources.js";
import {
  ASI_LEVELS, CASTER_KIND, CLASS_FEATURES, CLASS_HIT_DIE, CLASS_SPELL_ABILITY, KNOWN_CLASSES,
  SUBCLASS_FEATURE_LEVELS, XP_THRESHOLDS, slugIndex,
} from "./tables.js";

export { XP_THRESHOLDS };

/** Character level for a given XP total (1-20). */
export function levelForXp(xp: number): number {
  let level = 1;
  for (let l = 2; l <= 20; l++) if (xp >= XP_THRESHOLDS[l]) level = l;
  return level;
}

/** XP needed to reach a level. */
export function xpForLevel(level: number): number {
  return XP_THRESHOLDS[Math.min(20, Math.max(1, level))];
}

export interface LevelUpChoices {
  /** SRD subclass index chosen at level 3 */
  subclass?: string;
  /** Feat SRD index taken for an ASI/feat slot or Epic Boon */
  feat?: string;
  /** Ability score increases, e.g. { str: 2 } or { str: 1, con: 1 } (scores cap at 20) */
  abilityIncreases?: Partial<Record<AbilityName, number>>;
}

export interface LevelUpOptions {
  /** SRD class index to advance (new class = multiclass) */
  class: string;
  /** The hit die roll, or "average" (default) for the fixed value */
  hpRoll?: number | "average";
  choices?: LevelUpChoices;
}

export interface LevelUpResult {
  sheet: CharacterSheet;
  class: string;
  classLevel: number;
  totalLevel: number;
  hpGained: number;
  featuresAdded: Feature[];
  /** Decisions the player still needs to make */
  pending: string[];
  message: string;
}

export function applyLevelUp(sheet: CharacterSheet, opts: LevelUpOptions): LevelUpResult {
  const cls = slugIndex(opts.class);
  if (!KNOWN_CLASSES.includes(cls)) throw new Error(`Unknown class "${opts.class}". Known: ${KNOWN_CLASSES.join(", ")}.`);
  const totalBefore = sheet.classes.reduce((n, c) => n + c.level, 0);
  if (totalBefore >= 20) throw new Error(`${sheet.name} is already level 20.`);

  const s = cloneSheet(sheet);
  let entry = s.classes.find((c) => slugIndex(c.class) === cls);
  if (entry) entry.level += 1;
  else {
    entry = { class: cls, level: 1 };
    s.classes.push(entry);
  }
  const classLevel = entry.level;
  const totalLevel = totalBefore + 1;

  // Hit dice and HP
  const die = CLASS_HIT_DIE[cls];
  const hd = s.hitDice.find((h) => h.die === die);
  if (hd) hd.total += 1;
  else s.hitDice.push({ die, total: 1, used: 0 });
  const con = abilityMod(s.abilities.con);
  let base: number;
  if (opts.hpRoll === undefined || opts.hpRoll === "average") base = die / 2 + 1;
  else {
    if (!Number.isInteger(opts.hpRoll) || opts.hpRoll < 1 || opts.hpRoll > die) throw new Error(`hpRoll must be 1-${die} for a d${die}.`);
    base = opts.hpRoll;
  }
  const hpGained = Math.max(1, base + con);
  s.hp.max += hpGained;
  s.hp.current += hpGained;

  // Choices
  const choices = opts.choices ?? {};
  if (choices.subclass) entry.subclass = slugIndex(choices.subclass);
  if (choices.feat && !s.feats.includes(slugIndex(choices.feat))) s.feats.push(slugIndex(choices.feat));
  if (choices.abilityIncreases) {
    for (const [ab, inc] of Object.entries(choices.abilityIncreases) as [AbilityName, number][]) {
      if (!inc) continue;
      s.abilities[ab] = Math.min(20, s.abilities[ab] + inc);
    }
  }

  // Spell slots
  const kind = CASTER_KIND[cls];
  if (kind !== "none") {
    const expected = expectedSlots(s);
    if (!s.spellcasting) {
      s.spellcasting = {
        ability: CLASS_SPELL_ABILITY[cls], cantrips: [], prepared: [], alwaysPrepared: [], slots: {},
      };
    }
    const sc = s.spellcasting;
    for (const [lvl, max] of Object.entries(expected.slots)) {
      const cur = sc.slots[lvl];
      sc.slots[lvl] = { max, used: Math.min(cur?.used ?? 0, max) };
    }
    if (expected.pact) {
      sc.pactSlots = {
        level: expected.pact.level,
        max: expected.pact.count,
        used: Math.min(sc.pactSlots?.used ?? 0, expected.pact.count),
      };
    }
  }

  // Feature stubs
  const featuresAdded: Feature[] = [];
  for (const name of CLASS_FEATURES[cls]?.[classLevel] ?? []) {
    if (s.features.some((f) => f.name === name && slugIndex(f.source) === cls)) continue;
    const feature: Feature = { name, source: cls, description: "See SRD" };
    s.features.push(feature);
    featuresAdded.push(feature);
  }

  // Pending decisions
  const pending: string[] = [];
  if (classLevel === 3 && !entry.subclass) pending.push(`Choose a ${cls} subclass (level 3).`);
  if (ASI_LEVELS[cls]?.includes(classLevel) && !choices.feat && !choices.abilityIncreases) {
    pending.push(`Ability Score Improvement or a feat (${cls} level ${classLevel}).`);
  }
  if (classLevel === 19 && !choices.feat) pending.push(`Epic Boon feat (${cls} level 19).`);
  if (SUBCLASS_FEATURE_LEVELS[cls]?.includes(classLevel) && classLevel !== 3) {
    pending.push(`Record the ${entry.subclass ?? cls} subclass feature gained at level ${classLevel} (look it up with srd tools).`);
  }
  if (kind !== "none") pending.push(`Review prepared spells and cantrips for ${cls} level ${classLevel}.`);

  const validated = validateSheet(s);
  const bits = [
    `${validated.name} is now ${cls} ${classLevel} (character level ${totalLevel})`,
    `+${hpGained} HP (max ${validated.hp.max})`,
  ];
  if (featuresAdded.length) bits.push(`new features: ${featuresAdded.map((f) => f.name).join(", ")}`);
  if (pending.length) bits.push(`pending: ${pending.join(" ")}`);
  return {
    sheet: validated, class: cls, classLevel, totalLevel, hpGained, featuresAdded, pending,
    message: bits.join("; ") + ".",
  };
}
