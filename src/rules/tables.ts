/**
 * Small reference tables from the 2024 rules (SRD 5.2.1, CC-BY-4.0),
 * embedded here so the deterministic rules engine does not depend on the
 * SRD data loader.
 */
import type { AbilityName, SkillName } from "./schema.js";

/** Proficiency bonus by total character level (index 1..20). */
export const PROFICIENCY_BONUS: readonly number[] = [
  0, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6,
];

/** XP needed to reach each level (index = level). */
export const XP_THRESHOLDS: readonly number[] = [
  0, 0, 300, 900, 2_700, 6_500, 14_000, 23_000, 34_000, 48_000, 64_000,
  85_000, 100_000, 120_000, 140_000, 165_000, 195_000, 225_000, 265_000, 305_000, 355_000,
];

export const CLASS_HIT_DIE: Readonly<Record<string, number>> = {
  barbarian: 12,
  fighter: 10, paladin: 10, ranger: 10,
  bard: 8, cleric: 8, druid: 8, monk: 8, rogue: 8, warlock: 8,
  sorcerer: 6, wizard: 6,
};

export type CasterKind = "full" | "half" | "pact" | "none";

export const CASTER_KIND: Readonly<Record<string, CasterKind>> = {
  bard: "full", cleric: "full", druid: "full", sorcerer: "full", wizard: "full",
  paladin: "half", ranger: "half",
  warlock: "pact",
  barbarian: "none", fighter: "none", monk: "none", rogue: "none",
};

/** Default spellcasting ability per class. */
export const CLASS_SPELL_ABILITY: Readonly<Record<string, AbilityName>> = {
  bard: "cha", cleric: "wis", druid: "wis", paladin: "cha", ranger: "wis",
  sorcerer: "cha", warlock: "cha", wizard: "int",
};

/**
 * Spell slots per spell level for a full caster (also the Multiclass
 * Spellcaster table). Row index = caster level 1..20; column index = spell level 1..9.
 */
export const FULL_CASTER_SLOTS: readonly (readonly number[])[] = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/** Warlock Pact Magic: [slot count, slot level] by warlock level. */
export const PACT_SLOTS: readonly (readonly [count: number, level: number])[] = [
  [0, 0],
  [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5],
  [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5],
];

export interface ArmorEntry {
  index: string;
  name: string;
  category: "light" | "medium" | "heavy" | "shield";
  /** Base AC (or bonus for a shield) */
  ac: number;
  /** Maximum Dex modifier added; undefined = unlimited, 0 = none */
  dexCap?: number;
  strength?: number;
  stealthDisadvantage: boolean;
  weight: number;
  aliases: readonly string[];
}

export const ARMOR: readonly ArmorEntry[] = [
  { index: "padded-armor", name: "Padded Armor", category: "light", ac: 11, stealthDisadvantage: true, weight: 8, aliases: ["padded"] },
  { index: "leather-armor", name: "Leather Armor", category: "light", ac: 11, stealthDisadvantage: false, weight: 10, aliases: ["leather"] },
  { index: "studded-leather-armor", name: "Studded Leather Armor", category: "light", ac: 12, stealthDisadvantage: false, weight: 13, aliases: ["studded-leather"] },
  { index: "hide-armor", name: "Hide Armor", category: "medium", ac: 12, dexCap: 2, stealthDisadvantage: false, weight: 12, aliases: ["hide"] },
  { index: "chain-shirt", name: "Chain Shirt", category: "medium", ac: 13, dexCap: 2, stealthDisadvantage: false, weight: 20, aliases: [] },
  { index: "scale-mail", name: "Scale Mail", category: "medium", ac: 14, dexCap: 2, stealthDisadvantage: true, weight: 45, aliases: [] },
  { index: "breastplate", name: "Breastplate", category: "medium", ac: 14, dexCap: 2, stealthDisadvantage: false, weight: 20, aliases: [] },
  { index: "half-plate-armor", name: "Half Plate Armor", category: "medium", ac: 15, dexCap: 2, stealthDisadvantage: true, weight: 40, aliases: ["half-plate"] },
  { index: "ring-mail", name: "Ring Mail", category: "heavy", ac: 14, dexCap: 0, stealthDisadvantage: true, weight: 40, aliases: [] },
  { index: "chain-mail", name: "Chain Mail", category: "heavy", ac: 16, dexCap: 0, strength: 13, stealthDisadvantage: true, weight: 55, aliases: ["chainmail"] },
  { index: "splint-armor", name: "Splint Armor", category: "heavy", ac: 17, dexCap: 0, strength: 15, stealthDisadvantage: true, weight: 60, aliases: ["splint"] },
  { index: "plate-armor", name: "Plate Armor", category: "heavy", ac: 18, dexCap: 0, strength: 15, stealthDisadvantage: true, weight: 65, aliases: ["plate"] },
  { index: "shield", name: "Shield", category: "shield", ac: 2, stealthDisadvantage: false, weight: 6, aliases: [] },
];

export type WeaponProperty =
  | "ammunition" | "finesse" | "heavy" | "light" | "loading" | "reach"
  | "thrown" | "two-handed" | "versatile";

export interface WeaponEntry {
  index: string;
  name: string;
  category: "simple" | "martial";
  kind: "melee" | "ranged";
  damage: string;
  damageType: string;
  properties: readonly WeaponProperty[];
  versatile?: string;
  range?: readonly [normal: number, long: number];
  mastery: string;
}

export const WEAPONS: readonly WeaponEntry[] = [
  // Simple melee
  { index: "club", name: "Club", category: "simple", kind: "melee", damage: "1d4", damageType: "bludgeoning", properties: ["light"], mastery: "Slow" },
  { index: "dagger", name: "Dagger", category: "simple", kind: "melee", damage: "1d4", damageType: "piercing", properties: ["finesse", "light", "thrown"], range: [20, 60], mastery: "Nick" },
  { index: "greatclub", name: "Greatclub", category: "simple", kind: "melee", damage: "1d8", damageType: "bludgeoning", properties: ["two-handed"], mastery: "Push" },
  { index: "handaxe", name: "Handaxe", category: "simple", kind: "melee", damage: "1d6", damageType: "slashing", properties: ["light", "thrown"], range: [20, 60], mastery: "Vex" },
  { index: "javelin", name: "Javelin", category: "simple", kind: "melee", damage: "1d6", damageType: "piercing", properties: ["thrown"], range: [30, 120], mastery: "Slow" },
  { index: "light-hammer", name: "Light Hammer", category: "simple", kind: "melee", damage: "1d4", damageType: "bludgeoning", properties: ["light", "thrown"], range: [20, 60], mastery: "Nick" },
  { index: "mace", name: "Mace", category: "simple", kind: "melee", damage: "1d6", damageType: "bludgeoning", properties: [], mastery: "Sap" },
  { index: "quarterstaff", name: "Quarterstaff", category: "simple", kind: "melee", damage: "1d6", damageType: "bludgeoning", properties: ["versatile"], versatile: "1d8", mastery: "Topple" },
  { index: "sickle", name: "Sickle", category: "simple", kind: "melee", damage: "1d4", damageType: "slashing", properties: ["light"], mastery: "Nick" },
  { index: "spear", name: "Spear", category: "simple", kind: "melee", damage: "1d6", damageType: "piercing", properties: ["thrown", "versatile"], versatile: "1d8", range: [20, 60], mastery: "Sap" },
  // Simple ranged
  { index: "dart", name: "Dart", category: "simple", kind: "ranged", damage: "1d4", damageType: "piercing", properties: ["finesse", "thrown"], range: [20, 60], mastery: "Vex" },
  { index: "light-crossbow", name: "Light Crossbow", category: "simple", kind: "ranged", damage: "1d8", damageType: "piercing", properties: ["ammunition", "loading", "two-handed"], range: [80, 320], mastery: "Slow" },
  { index: "shortbow", name: "Shortbow", category: "simple", kind: "ranged", damage: "1d6", damageType: "piercing", properties: ["ammunition", "two-handed"], range: [80, 320], mastery: "Vex" },
  { index: "sling", name: "Sling", category: "simple", kind: "ranged", damage: "1d4", damageType: "bludgeoning", properties: ["ammunition"], range: [30, 120], mastery: "Slow" },
  // Martial melee
  { index: "battleaxe", name: "Battleaxe", category: "martial", kind: "melee", damage: "1d8", damageType: "slashing", properties: ["versatile"], versatile: "1d10", mastery: "Topple" },
  { index: "flail", name: "Flail", category: "martial", kind: "melee", damage: "1d8", damageType: "bludgeoning", properties: [], mastery: "Sap" },
  { index: "glaive", name: "Glaive", category: "martial", kind: "melee", damage: "1d10", damageType: "slashing", properties: ["heavy", "reach", "two-handed"], mastery: "Graze" },
  { index: "greataxe", name: "Greataxe", category: "martial", kind: "melee", damage: "1d12", damageType: "slashing", properties: ["heavy", "two-handed"], mastery: "Cleave" },
  { index: "greatsword", name: "Greatsword", category: "martial", kind: "melee", damage: "2d6", damageType: "slashing", properties: ["heavy", "two-handed"], mastery: "Graze" },
  { index: "halberd", name: "Halberd", category: "martial", kind: "melee", damage: "1d10", damageType: "slashing", properties: ["heavy", "reach", "two-handed"], mastery: "Cleave" },
  { index: "lance", name: "Lance", category: "martial", kind: "melee", damage: "1d10", damageType: "piercing", properties: ["heavy", "reach", "two-handed"], mastery: "Topple" },
  { index: "longsword", name: "Longsword", category: "martial", kind: "melee", damage: "1d8", damageType: "slashing", properties: ["versatile"], versatile: "1d10", mastery: "Sap" },
  { index: "maul", name: "Maul", category: "martial", kind: "melee", damage: "2d6", damageType: "bludgeoning", properties: ["heavy", "two-handed"], mastery: "Topple" },
  { index: "morningstar", name: "Morningstar", category: "martial", kind: "melee", damage: "1d8", damageType: "piercing", properties: [], mastery: "Sap" },
  { index: "pike", name: "Pike", category: "martial", kind: "melee", damage: "1d10", damageType: "piercing", properties: ["heavy", "reach", "two-handed"], mastery: "Push" },
  { index: "rapier", name: "Rapier", category: "martial", kind: "melee", damage: "1d8", damageType: "piercing", properties: ["finesse"], mastery: "Vex" },
  { index: "scimitar", name: "Scimitar", category: "martial", kind: "melee", damage: "1d6", damageType: "slashing", properties: ["finesse", "light"], mastery: "Nick" },
  { index: "shortsword", name: "Shortsword", category: "martial", kind: "melee", damage: "1d6", damageType: "piercing", properties: ["finesse", "light"], mastery: "Vex" },
  { index: "trident", name: "Trident", category: "martial", kind: "melee", damage: "1d8", damageType: "piercing", properties: ["thrown", "versatile"], versatile: "1d10", range: [20, 60], mastery: "Topple" },
  { index: "warhammer", name: "Warhammer", category: "martial", kind: "melee", damage: "1d8", damageType: "bludgeoning", properties: ["versatile"], versatile: "1d10", mastery: "Push" },
  { index: "war-pick", name: "War Pick", category: "martial", kind: "melee", damage: "1d8", damageType: "piercing", properties: ["versatile"], versatile: "1d10", mastery: "Sap" },
  { index: "whip", name: "Whip", category: "martial", kind: "melee", damage: "1d4", damageType: "slashing", properties: ["finesse", "reach"], mastery: "Slow" },
  // Martial ranged
  { index: "blowgun", name: "Blowgun", category: "martial", kind: "ranged", damage: "1", damageType: "piercing", properties: ["ammunition", "loading"], range: [25, 100], mastery: "Vex" },
  { index: "hand-crossbow", name: "Hand Crossbow", category: "martial", kind: "ranged", damage: "1d6", damageType: "piercing", properties: ["ammunition", "light", "loading"], range: [30, 120], mastery: "Vex" },
  { index: "heavy-crossbow", name: "Heavy Crossbow", category: "martial", kind: "ranged", damage: "1d10", damageType: "piercing", properties: ["ammunition", "heavy", "loading", "two-handed"], range: [100, 400], mastery: "Push" },
  { index: "longbow", name: "Longbow", category: "martial", kind: "ranged", damage: "1d8", damageType: "piercing", properties: ["ammunition", "heavy", "two-handed"], range: [150, 600], mastery: "Slow" },
  { index: "musket", name: "Musket", category: "martial", kind: "ranged", damage: "1d12", damageType: "piercing", properties: ["ammunition", "loading", "two-handed"], range: [40, 120], mastery: "Slow" },
  { index: "pistol", name: "Pistol", category: "martial", kind: "ranged", damage: "1d10", damageType: "piercing", properties: ["ammunition", "loading"], range: [30, 90], mastery: "Vex" },
];

export const SKILL_ABILITY: Readonly<Record<SkillName, AbilityName>> = {
  acrobatics: "dex", animal_handling: "wis", arcana: "int", athletics: "str",
  deception: "cha", history: "int", insight: "wis", intimidation: "cha",
  investigation: "int", medicine: "wis", nature: "int", perception: "wis",
  performance: "cha", persuasion: "cha", religion: "int", sleight_of_hand: "dex",
  stealth: "dex", survival: "wis",
};

/** Levels at which each class gains Ability Score Improvement (2024). */
export const ASI_LEVELS: Readonly<Record<string, readonly number[]>> = {
  barbarian: [4, 8, 12, 16], bard: [4, 8, 12, 16], cleric: [4, 8, 12, 16],
  druid: [4, 8, 12, 16], fighter: [4, 6, 8, 12, 14, 16], monk: [4, 8, 12, 16],
  paladin: [4, 8, 12, 16], ranger: [4, 8, 12, 16], rogue: [4, 8, 10, 12, 16],
  sorcerer: [4, 8, 12, 16], warlock: [4, 8, 12, 16], wizard: [4, 8, 12, 16],
};

/**
 * Named class features by class and level (2024 class tables). "Subclass
 * feature", "Ability Score Improvement", "Epic Boon" and the subclass choice
 * itself are deliberately omitted; they are reported via `pending` instead.
 */
export const CLASS_FEATURES: Readonly<Record<string, Readonly<Record<number, readonly string[]>>>> = {
  barbarian: {
    1: ["Rage", "Unarmored Defense", "Weapon Mastery"], 2: ["Danger Sense", "Reckless Attack"],
    3: ["Primal Knowledge"], 5: ["Extra Attack", "Fast Movement"], 7: ["Feral Instinct", "Instinctive Pounce"],
    9: ["Brutal Strike"], 11: ["Relentless Rage"], 13: ["Improved Brutal Strike"], 15: ["Persistent Rage"],
    17: ["Improved Brutal Strike"], 18: ["Indomitable Might"], 20: ["Primal Champion"],
  },
  bard: {
    1: ["Bardic Inspiration", "Spellcasting"], 2: ["Expertise", "Jack of All Trades"], 5: ["Font of Inspiration"],
    7: ["Countercharm"], 9: ["Expertise"], 10: ["Magical Secrets"], 18: ["Superior Inspiration"], 20: ["Words of Creation"],
  },
  cleric: {
    1: ["Spellcasting", "Divine Order"], 2: ["Channel Divinity"], 5: ["Sear Undead"], 7: ["Blessed Strikes"],
    10: ["Divine Intervention"], 14: ["Improved Blessed Strikes"], 20: ["Greater Divine Intervention"],
  },
  druid: {
    1: ["Spellcasting", "Druidic", "Primal Order"], 2: ["Wild Shape", "Wild Companion"], 5: ["Wild Resurgence"],
    7: ["Elemental Fury"], 15: ["Improved Elemental Fury"], 18: ["Beast Spells"], 20: ["Archdruid"],
  },
  fighter: {
    1: ["Fighting Style", "Second Wind", "Weapon Mastery"], 2: ["Action Surge", "Tactical Mind"],
    5: ["Extra Attack", "Tactical Shift"], 9: ["Indomitable", "Tactical Master"], 11: ["Two Extra Attacks"],
    13: ["Studied Attacks"], 20: ["Three Extra Attacks"],
  },
  monk: {
    1: ["Martial Arts", "Unarmored Defense"], 2: ["Monk's Focus", "Unarmored Movement", "Uncanny Metabolism"],
    3: ["Deflect Attacks"], 4: ["Slow Fall"], 5: ["Extra Attack", "Stunning Strike"], 6: ["Empowered Strikes"],
    7: ["Evasion"], 9: ["Acrobatic Movement"], 10: ["Heightened Focus", "Self-Restoration"], 13: ["Deflect Energy"],
    14: ["Disciplined Survivor"], 15: ["Perfect Focus"], 18: ["Superior Defense"], 20: ["Body and Mind"],
  },
  paladin: {
    1: ["Lay On Hands", "Spellcasting", "Weapon Mastery"], 2: ["Fighting Style", "Paladin's Smite"],
    3: ["Channel Divinity"], 5: ["Extra Attack", "Faithful Steed"], 6: ["Aura of Protection"], 9: ["Abjure Foes"],
    10: ["Aura of Courage"], 11: ["Radiant Strikes"], 14: ["Restoring Touch"], 18: ["Aura Expansion"],
  },
  ranger: {
    1: ["Spellcasting", "Favored Enemy", "Weapon Mastery"], 2: ["Deft Explorer", "Fighting Style"],
    5: ["Extra Attack"], 6: ["Roving"], 9: ["Expertise"], 10: ["Tireless"], 13: ["Relentless Hunter"],
    14: ["Nature's Veil"], 17: ["Precise Hunter"], 18: ["Feral Senses"], 20: ["Foe Slayer"],
  },
  rogue: {
    1: ["Expertise", "Sneak Attack", "Thieves' Cant", "Weapon Mastery"], 2: ["Cunning Action"], 3: ["Steady Aim"],
    5: ["Cunning Strike", "Uncanny Dodge"], 6: ["Expertise"], 7: ["Evasion", "Reliable Talent"],
    11: ["Improved Cunning Strike"], 14: ["Devious Strikes"], 15: ["Slippery Mind"], 18: ["Elusive"], 20: ["Stroke of Luck"],
  },
  sorcerer: {
    1: ["Spellcasting", "Innate Sorcery"], 2: ["Font of Magic", "Metamagic"], 5: ["Sorcerous Restoration"],
    7: ["Sorcery Incarnate"], 10: ["Metamagic"], 17: ["Metamagic"], 20: ["Arcane Apotheosis"],
  },
  warlock: {
    1: ["Eldritch Invocations", "Pact Magic"], 2: ["Magical Cunning"], 9: ["Contact Patron"],
    11: ["Mystic Arcanum (level 6 spell)"], 13: ["Mystic Arcanum (level 7 spell)"],
    15: ["Mystic Arcanum (level 8 spell)"], 17: ["Mystic Arcanum (level 9 spell)"], 20: ["Eldritch Master"],
  },
  wizard: {
    1: ["Spellcasting", "Ritual Adept", "Arcane Recovery"], 2: ["Scholar"], 5: ["Memorize Spell"],
    18: ["Spell Mastery"], 20: ["Signature Spells"],
  },
};

/** Levels at which each class gains a subclass-granted feature (for pending notes). */
export const SUBCLASS_FEATURE_LEVELS: Readonly<Record<string, readonly number[]>> = {
  barbarian: [3, 6, 10, 14], bard: [3, 6, 14], cleric: [3, 6, 17], druid: [3, 6, 10, 14],
  fighter: [3, 7, 10, 15, 18], monk: [3, 6, 11, 17], paladin: [3, 7, 15, 20], ranger: [3, 7, 11, 15],
  rogue: [3, 9, 13, 17], sorcerer: [3, 6, 14, 18], warlock: [3, 6, 10, 14], wizard: [3, 6, 10, 14],
};

export const KNOWN_CLASSES = Object.keys(CLASS_HIT_DIE);

/** Normalize a display name or index into an SRD-style slug ("Chain Mail" -> "chain-mail"). */
export function slugIndex(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function findArmor(nameOrIndex: string): ArmorEntry | undefined {
  const s = slugIndex(nameOrIndex);
  return ARMOR.find((a) => a.index === s || a.aliases.includes(s));
}

export function findWeapon(nameOrIndex: string): WeaponEntry | undefined {
  const s = slugIndex(nameOrIndex);
  return WEAPONS.find((w) => w.index === s);
}
