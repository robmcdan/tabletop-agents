/**
 * Character sheet schema. This is the shared contract between the rules
 * engine, the character generator, the persistence layer, and the agent
 * prompts. Everything a player (human or agent) needs to run a character
 * lives here, following the 2024 Player's Handbook / SRD 5.2.1 layout.
 *
 * Derived values (modifiers, proficiency bonus, AC, spell DC, etc.) are NOT
 * stored. They are computed by src/rules/derive.ts from the stored fields so
 * the sheet can never drift out of sync with its own numbers.
 */
import { z } from "zod";

export const AbilityName = z.enum(["str", "dex", "con", "int", "wis", "cha"]);
export type AbilityName = z.infer<typeof AbilityName>;

export const SkillName = z.enum([
  "acrobatics", "animal_handling", "arcana", "athletics", "deception",
  "history", "insight", "intimidation", "investigation", "medicine",
  "nature", "perception", "performance", "persuasion", "religion",
  "sleight_of_hand", "stealth", "survival",
]);
export type SkillName = z.infer<typeof SkillName>;

export const Size = z.enum(["tiny", "small", "medium", "large", "huge", "gargantuan"]);

export const Condition = z.enum([
  "blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated",
  "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained",
  "stunned", "unconscious",
]);
export type Condition = z.infer<typeof Condition>;

export const ClassLevel = z.object({
  /** SRD index, e.g. "fighter" */
  class: z.string(),
  level: z.number().int().min(1).max(20),
  /** SRD index, e.g. "champion"; chosen at level 3 */
  subclass: z.string().optional(),
});

export const HitDice = z.object({
  /** Die size, e.g. 10 for d10 */
  die: z.number().int(),
  total: z.number().int().min(0),
  used: z.number().int().min(0),
});

export const Item = z.object({
  /** Display name, e.g. "Longsword" */
  name: z.string(),
  /** SRD equipment or magic item index when known, e.g. "longsword" */
  srdIndex: z.string().optional(),
  quantity: z.number().int().min(1).default(1),
  equipped: z.boolean().default(false),
  /** Attuned magic item */
  attuned: z.boolean().default(false),
  notes: z.string().optional(),
});
export type Item = z.infer<typeof Item>;

export const Coins = z.object({
  cp: z.number().int().min(0).default(0),
  sp: z.number().int().min(0).default(0),
  ep: z.number().int().min(0).default(0),
  gp: z.number().int().min(0).default(0),
  pp: z.number().int().min(0).default(0),
});

export const SpellSlots = z.record(
  /** Spell level 1-9 as a string key */
  z.string(),
  z.object({ max: z.number().int().min(0), used: z.number().int().min(0) }),
);

export const Spellcasting = z.object({
  ability: AbilityName,
  /** Cantrip SRD indexes */
  cantrips: z.array(z.string()).default([]),
  /** Prepared (or known) leveled spells, SRD indexes */
  prepared: z.array(z.string()).default([]),
  /** Spells always prepared from subclass/species/feat, SRD indexes */
  alwaysPrepared: z.array(z.string()).default([]),
  slots: SpellSlots.default({}),
  /** Pact Magic slots for warlocks: level + count */
  pactSlots: z.object({ level: z.number().int(), max: z.number().int(), used: z.number().int() }).optional(),
  concentratingOn: z.string().optional(),
});

export const Feature = z.object({
  name: z.string(),
  /** Where it came from: class, subclass, species, background, feat */
  source: z.string(),
  /** Short rules text the player can act on */
  description: z.string(),
  /** Limited uses, if any */
  uses: z.object({
    max: z.number().int(),
    used: z.number().int().default(0),
    recharge: z.enum(["short_rest", "long_rest", "dawn", "none"]),
  }).optional(),
});
export type Feature = z.infer<typeof Feature>;

export const Personality = z.object({
  traits: z.array(z.string()).default([]),
  ideals: z.array(z.string()).default([]),
  bonds: z.array(z.string()).default([]),
  flaws: z.array(z.string()).default([]),
  appearance: z.string().default(""),
  /** Short biography the character would tell a stranger */
  backstory: z.string().default(""),
  /** Things the character knows but hides; only the character's own player sees this */
  secrets: z.array(z.string()).default([]),
  goals: z.array(z.string()).default([]),
  /** Guidance for the agent on voice, mannerisms, speech patterns */
  voice: z.string().default(""),
});

export const DeathSaves = z.object({
  successes: z.number().int().min(0).max(3).default(0),
  failures: z.number().int().min(0).max(3).default(0),
});

export const CharacterSheet = z.object({
  /** Stable slug, also the file name: characters/<id>.json */
  id: z.string(),
  name: z.string(),
  /** Who runs this character */
  controller: z.enum(["agent", "human"]),
  /** Agent-only: model alias or id for the player agent */
  model: z.string().optional(),

  species: z.string(),
  /** Some species have lineages/sub-options in 2024 (e.g. Elf: Drow, High, Wood) */
  lineage: z.string().optional(),
  size: Size.default("medium"),
  speed: z.number().int().default(30),
  background: z.string(),
  alignment: z.string().default("neutral"),
  classes: z.array(ClassLevel).min(1),
  xp: z.number().int().min(0).default(0),

  abilities: z.object({
    str: z.number().int().min(1).max(30),
    dex: z.number().int().min(1).max(30),
    con: z.number().int().min(1).max(30),
    int: z.number().int().min(1).max(30),
    wis: z.number().int().min(1).max(30),
    cha: z.number().int().min(1).max(30),
  }),

  proficiencies: z.object({
    saves: z.array(AbilityName).default([]),
    skills: z.array(SkillName).default([]),
    /** Skills with Expertise (double proficiency) */
    expertise: z.array(SkillName).default([]),
    armor: z.array(z.string()).default([]),
    weapons: z.array(z.string()).default([]),
    tools: z.array(z.string()).default([]),
    languages: z.array(z.string()).default(["common"]),
  }),

  /** Weapon Mastery properties the character can use, by weapon SRD index */
  weaponMasteries: z.array(z.string()).default([]),

  hp: z.object({
    max: z.number().int().min(1),
    current: z.number().int(),
    temp: z.number().int().min(0).default(0),
  }),
  hitDice: z.array(HitDice).default([]),
  /** Explicit AC override (e.g. from a magic item or a DM ruling). Otherwise derived. */
  acOverride: z.number().int().optional(),
  deathSaves: DeathSaves.default({ successes: 0, failures: 0 }),
  conditions: z.array(Condition).default([]),
  exhaustion: z.number().int().min(0).max(6).default(0),
  heroicInspiration: z.boolean().default(false),

  features: z.array(Feature).default([]),
  /** Feat SRD indexes (origin feat from background + general feats from levels) */
  feats: z.array(z.string()).default([]),

  equipment: z.array(Item).default([]),
  coins: Coins.default({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }),

  spellcasting: Spellcasting.optional(),

  personality: Personality.default({
    traits: [], ideals: [], bonds: [], flaws: [], appearance: "", backstory: "",
    secrets: [], goals: [], voice: "",
  }),

  /** Free-form notes written by the player or DM */
  notes: z.string().default(""),
});
export type CharacterSheet = z.infer<typeof CharacterSheet>;
export type CharacterSheetInput = z.input<typeof CharacterSheet>;

export function parseCharacterSheet(raw: unknown): CharacterSheet {
  return CharacterSheet.parse(raw);
}
