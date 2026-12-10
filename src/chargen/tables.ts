/**
 * Static choice tables for the character generator: ability priorities,
 * standard-array assignments, spell loadouts, weapon and skill preferences,
 * languages, feats, limited-use features, subclass spell lists, party roles.
 *
 * Priorities follow the SRD 5.2.1 "Standard Array by Class" table
 * (highest score first); everything else is an opinionated but sensible
 * default that the SRD leaves to the player.
 */
import type { AbilityName, SkillName } from "../rules/schema.js";

export const ABILITIES: AbilityName[] = ["str", "dex", "con", "int", "wis", "cha"];
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export const POINT_BUY_SPREAD = [15, 14, 14, 12, 8, 8]; // costs 9+7+7+4+0+0 = 27
export const POINT_COSTS: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

export const CLASSES = [
  "barbarian", "bard", "cleric", "druid", "fighter", "monk",
  "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard",
] as const;
export type ClassIndex = (typeof CLASSES)[number];

/** Ability priority per class, highest first (SRD Standard Array by Class). */
export const CLASS_PRIORITY: Record<string, AbilityName[]> = {
  barbarian: ["str", "con", "dex", "wis", "int", "cha"],
  bard: ["cha", "dex", "int", "con", "wis", "str"],
  cleric: ["wis", "str", "con", "cha", "int", "dex"],
  druid: ["wis", "con", "int", "dex", "cha", "str"],
  fighter: ["str", "dex", "con", "cha", "wis", "int"],
  monk: ["dex", "wis", "con", "str", "int", "cha"],
  paladin: ["str", "cha", "con", "wis", "dex", "int"],
  ranger: ["dex", "wis", "con", "str", "cha", "int"],
  rogue: ["dex", "int", "con", "str", "wis", "cha"],
  sorcerer: ["cha", "con", "dex", "wis", "str", "int"],
  warlock: ["cha", "dex", "con", "int", "wis", "str"],
  wizard: ["int", "wis", "con", "dex", "cha", "str"],
};

export const CASTER_CLASSES = new Set(["bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "warlock", "wizard"]);
export const MARTIAL_CLASSES = new Set(["barbarian", "fighter", "monk", "paladin", "ranger", "rogue"]);

/** Weapon Mastery count at level 1 for classes without a column in levels.json. */
export const FIXED_MASTERY_COUNT: Record<string, number> = { paladin: 2, ranger: 2, rogue: 2 };

/** Preferred main-hand weapon per class, in order; first one carried wins. */
export const MAIN_WEAPON: Record<string, string[]> = {
  barbarian: ["greataxe", "greatsword", "maul", "handaxe"],
  bard: ["rapier", "shortsword", "dagger"],
  cleric: ["mace", "warhammer", "morningstar", "quarterstaff"],
  druid: ["quarterstaff", "sickle", "scimitar"],
  fighter: ["greatsword", "longsword", "longbow", "flail"],
  monk: ["spear", "shortsword", "dagger"],
  paladin: ["longsword", "warhammer", "greatsword"],
  ranger: ["longbow", "scimitar", "shortsword"],
  rogue: ["shortsword", "rapier", "shortbow", "dagger"],
  sorcerer: ["dagger", "spear", "quarterstaff"],
  warlock: ["dagger", "sickle", "quarterstaff"],
  wizard: ["dagger", "quarterstaff"],
};

/** Weapon Mastery preference per class (must also be carried and proficient). */
export const MASTERY_PREF: Record<string, string[]> = {
  barbarian: ["greataxe", "handaxe", "greatsword", "maul", "javelin"],
  fighter: ["greatsword", "flail", "javelin", "longbow", "scimitar", "shortsword", "longsword"],
  paladin: ["longsword", "javelin", "warhammer", "greatsword"],
  ranger: ["longbow", "shortsword", "scimitar", "shortbow"],
  rogue: ["shortsword", "shortbow", "dagger", "rapier"],
};

/** Skills a class most wants, used to pick class skill choices and Skilled/Expertise. */
export const SKILL_PREF: Record<string, SkillName[]> = {
  barbarian: ["athletics", "perception", "survival", "intimidation", "animal_handling", "nature"],
  bard: ["persuasion", "performance", "deception", "insight", "perception", "sleight_of_hand", "arcana", "history"],
  cleric: ["insight", "medicine", "religion", "persuasion", "history"],
  druid: ["nature", "perception", "survival", "animal_handling", "medicine", "insight"],
  fighter: ["athletics", "perception", "intimidation", "survival", "insight", "acrobatics"],
  monk: ["acrobatics", "stealth", "insight", "athletics", "religion", "history"],
  paladin: ["persuasion", "athletics", "insight", "religion", "intimidation", "medicine"],
  ranger: ["perception", "stealth", "survival", "nature", "athletics", "animal_handling", "insight", "investigation"],
  rogue: ["stealth", "sleight_of_hand", "perception", "investigation", "acrobatics", "deception", "insight", "persuasion"],
  sorcerer: ["arcana", "persuasion", "deception", "insight", "intimidation", "religion"],
  warlock: ["arcana", "deception", "intimidation", "investigation", "history", "religion"],
  wizard: ["arcana", "investigation", "history", "insight", "religion", "medicine", "nature"],
};

export const SKILL_ABILITY: Record<SkillName, AbilityName> = {
  acrobatics: "dex", animal_handling: "wis", arcana: "int", athletics: "str", deception: "cha",
  history: "int", insight: "wis", intimidation: "cha", investigation: "int", medicine: "wis",
  nature: "int", perception: "wis", performance: "cha", persuasion: "cha", religion: "int",
  sleight_of_hand: "dex", stealth: "dex", survival: "wis",
};

/** Background preference per class when none is given (scored, then rng among near-ties). */
export const BACKGROUNDS = ["acolyte", "criminal", "sage", "soldier"] as const;

/** Spellcasting ability per class (mirrors classes.json; used before SRD lookups). */
export const CASTING_ABILITY: Record<string, AbilityName> = {
  bard: "cha", cleric: "wis", druid: "wis", paladin: "cha", ranger: "wis",
  sorcerer: "cha", warlock: "cha", wizard: "int",
};

export interface Loadout {
  cantrips: string[];
  spells: Record<number, string[]>;
}

/** Ordered spell preferences per class; entries missing from the SRD are skipped. */
export const LOADOUT: Record<string, Loadout> = {
  bard: {
    cantrips: ["vicious-mockery", "mage-hand", "minor-illusion", "prestidigitation", "dancing-lights", "light", "message"],
    spells: {
      1: ["healing-word", "dissonant-whispers", "faerie-fire", "charm-person", "cure-wounds", "sleep", "heroism", "thunderwave", "detect-magic"],
      2: ["hold-person", "invisibility", "suggestion", "shatter", "lesser-restoration", "heat-metal", "enhance-ability", "see-invisibility"],
      3: ["hypnotic-pattern", "dispel-magic", "mass-healing-word", "fear", "major-image", "sending", "slow"],
      4: ["greater-invisibility", "polymorph", "dimension-door", "confusion", "freedom-of-movement"],
      5: ["hold-monster", "mass-cure-wounds", "greater-restoration", "dominate-person", "scrying"],
      6: ["mass-suggestion", "heroes-feast", "eyebite", "true-seeing", "find-the-path"],
      7: ["forcecage", "teleport", "regenerate", "resurrection"],
      8: ["dominate-monster", "mind-blank", "power-word-stun", "glibness"],
      9: ["foresight", "power-word-heal", "true-polymorph"],
    },
  },
  cleric: {
    cantrips: ["sacred-flame", "guidance", "thaumaturgy", "light", "spare-the-dying", "resistance", "mending"],
    spells: {
      1: ["cure-wounds", "bless", "guiding-bolt", "healing-word", "shield-of-faith", "sanctuary", "command", "detect-magic", "protection-from-evil-and-good"],
      2: ["spiritual-weapon", "aid", "lesser-restoration", "hold-person", "prayer-of-healing", "silence", "zone-of-truth", "augury"],
      3: ["spirit-guardians", "revivify", "mass-healing-word", "dispel-magic", "beacon-of-hope", "daylight", "protection-from-energy"],
      4: ["guardian-of-faith", "death-ward", "banishment", "freedom-of-movement", "divination"],
      5: ["greater-restoration", "flame-strike", "mass-cure-wounds", "commune", "raise-dead", "dispel-evil-and-good"],
      6: ["heal", "blade-barrier", "harm", "heroes-feast", "true-seeing", "word-of-recall"],
      7: ["regenerate", "fire-storm", "resurrection", "divine-word", "conjure-celestial"],
      8: ["holy-aura", "earthquake", "antimagic-field", "control-weather"],
      9: ["mass-heal", "true-resurrection", "gate", "astral-projection"],
    },
  },
  druid: {
    cantrips: ["produce-flame", "druidcraft", "guidance", "shillelagh", "starry-wisp", "mending", "resistance"],
    spells: {
      1: ["cure-wounds", "entangle", "faerie-fire", "healing-word", "goodberry", "thunderwave", "fog-cloud", "speak-with-animals", "detect-magic"],
      2: ["moonbeam", "spike-growth", "pass-without-trace", "lesser-restoration", "barkskin", "hold-person", "flaming-sphere", "heat-metal"],
      3: ["conjure-animals", "call-lightning", "dispel-magic", "plant-growth", "revivify", "sleet-storm", "protection-from-energy"],
      4: ["polymorph", "wall-of-fire", "ice-storm", "freedom-of-movement", "stoneskin", "conjure-woodland-beings"],
      5: ["greater-restoration", "wall-of-stone", "insect-plague", "conjure-elemental", "mass-cure-wounds", "commune-with-nature"],
      6: ["heal", "sunbeam", "wall-of-thorns", "heroes-feast", "transport-via-plants"],
      7: ["fire-storm", "regenerate", "plane-shift", "reverse-gravity"],
      8: ["earthquake", "sunburst", "animal-shapes", "control-weather"],
      9: ["shapechange", "foresight", "storm-of-vengeance"],
    },
  },
  paladin: {
    cantrips: [],
    spells: {
      1: ["bless", "cure-wounds", "shield-of-faith", "heroism", "searing-smite", "divine-favor", "command", "divine-smite", "protection-from-evil-and-good"],
      2: ["aid", "lesser-restoration", "shining-smite", "find-steed", "magic-weapon", "zone-of-truth", "warding-bond"],
      3: ["revivify", "dispel-magic", "remove-curse", "daylight", "create-food-and-water", "magic-circle"],
      4: ["death-ward", "aura-of-life", "banishment", "locate-creature"],
      5: ["greater-restoration", "dispel-evil-and-good", "raise-dead", "geas"],
    },
  },
  ranger: {
    cantrips: [],
    spells: {
      1: ["hunters-mark", "cure-wounds", "ensnaring-strike", "goodberry", "fog-cloud", "speak-with-animals", "longstrider", "entangle", "alarm"],
      2: ["pass-without-trace", "spike-growth", "lesser-restoration", "barkskin", "silence", "darkvision", "locate-object"],
      3: ["conjure-animals", "plant-growth", "protection-from-energy", "revivify", "water-breathing", "nondetection"],
      4: ["freedom-of-movement", "stoneskin", "locate-creature", "dominate-beast", "conjure-woodland-beings"],
      5: ["tree-stride", "greater-restoration", "commune-with-nature"],
    },
  },
  sorcerer: {
    cantrips: ["fire-bolt", "sorcerous-burst", "light", "prestidigitation", "mage-hand", "minor-illusion", "shocking-grasp", "message"],
    spells: {
      1: ["magic-missile", "shield", "chromatic-orb", "sleep", "mage-armor", "burning-hands", "feather-fall", "detect-magic"],
      2: ["misty-step", "scorching-ray", "web", "mirror-image", "hold-person", "invisibility", "blur", "shatter"],
      3: ["fireball", "counterspell", "haste", "fly", "hypnotic-pattern", "lightning-bolt", "dispel-magic"],
      4: ["greater-invisibility", "polymorph", "dimension-door", "banishment", "wall-of-fire", "ice-storm"],
      5: ["cone-of-cold", "hold-monster", "telekinesis", "wall-of-stone", "animate-objects"],
      6: ["chain-lightning", "disintegrate", "globe-of-invulnerability", "sunbeam", "true-seeing"],
      7: ["teleport", "finger-of-death", "fire-storm", "reverse-gravity", "delayed-blast-fireball"],
      8: ["power-word-stun", "dominate-monster", "sunburst", "earthquake"],
      9: ["wish", "meteor-swarm", "time-stop", "gate"],
    },
  },
  warlock: {
    cantrips: ["eldritch-blast", "minor-illusion", "prestidigitation", "mage-hand", "chill-touch", "true-strike"],
    spells: {
      1: ["hex", "hellish-rebuke", "charm-person", "protection-from-evil-and-good", "comprehend-languages", "expeditious-retreat", "bane"],
      2: ["misty-step", "hold-person", "invisibility", "suggestion", "mirror-image", "darkness", "spider-climb"],
      3: ["counterspell", "hypnotic-pattern", "fly", "fear", "dispel-magic", "vampiric-touch", "gaseous-form"],
      4: ["banishment", "dimension-door", "blight", "charm-monster", "hallucinatory-terrain"],
      5: ["hold-monster", "scrying", "dream", "contact-other-plane", "mislead"],
    },
  },
  wizard: {
    cantrips: ["fire-bolt", "mage-hand", "minor-illusion", "light", "prestidigitation", "ray-of-frost", "message", "shocking-grasp"],
    spells: {
      1: ["magic-missile", "shield", "mage-armor", "sleep", "detect-magic", "find-familiar", "thunderwave", "grease", "charm-person", "feather-fall", "identify", "comprehend-languages", "burning-hands", "chromatic-orb"],
      2: ["misty-step", "web", "scorching-ray", "mirror-image", "invisibility", "hold-person", "suggestion", "see-invisibility", "knock", "flaming-sphere", "detect-thoughts"],
      3: ["fireball", "counterspell", "haste", "fly", "dispel-magic", "hypnotic-pattern", "lightning-bolt", "slow", "tiny-hut"],
      4: ["greater-invisibility", "polymorph", "dimension-door", "wall-of-fire", "banishment", "ice-storm", "stoneskin", "arcane-eye"],
      5: ["wall-of-force", "cone-of-cold", "hold-monster", "telekinesis", "scrying", "animate-objects"],
      6: ["disintegrate", "chain-lightning", "globe-of-invulnerability", "true-seeing", "contingency", "mass-suggestion"],
      7: ["teleport", "finger-of-death", "forcecage", "reverse-gravity", "delayed-blast-fireball", "plane-shift"],
      8: ["power-word-stun", "mind-blank", "dominate-monster", "maze", "sunburst"],
      9: ["wish", "meteor-swarm", "time-stop", "foresight", "gate"],
    },
  },
};

/** Warlock Mystic Arcanum picks: warlock level -> spell. */
export const MYSTIC_ARCANUM: Record<number, string[]> = {
  11: ["circle-of-death", "true-seeing", "eyebite"],
  13: ["finger-of-death", "forcecage", "plane-shift"],
  15: ["dominate-monster", "demiplane", "power-word-stun"],
  17: ["foresight", "power-word-kill", "gate"],
};

/** Magic Initiate picks by spell list; cantrips first, then the level 1 spell preference. */
export const MAGIC_INITIATE: Record<"cleric" | "druid" | "wizard", { cantrips: string[]; spells: string[] }> = {
  cleric: { cantrips: ["guidance", "sacred-flame", "thaumaturgy", "light", "resistance"], spells: ["bless", "cure-wounds", "healing-word", "shield-of-faith", "guiding-bolt"] },
  druid: { cantrips: ["guidance", "produce-flame", "druidcraft", "shillelagh", "mending"], spells: ["goodberry", "cure-wounds", "entangle", "healing-word", "faerie-fire"] },
  wizard: { cantrips: ["mage-hand", "minor-illusion", "light", "prestidigitation", "fire-bolt", "message"], spells: ["shield", "find-familiar", "detect-magic", "magic-missile", "sleep", "feather-fall"] },
};

/** Which Magic Initiate list to prefer for the Versatile extra feat, by class. */
export const MAGIC_INITIATE_LIST_PREF: Record<string, ("cleric" | "druid" | "wizard")[]> = {
  barbarian: ["druid", "cleric", "wizard"], bard: ["wizard", "druid", "cleric"], cleric: ["wizard", "druid", "cleric"],
  druid: ["cleric", "wizard", "druid"], fighter: ["wizard", "cleric", "druid"], monk: ["wizard", "druid", "cleric"],
  paladin: ["cleric", "wizard", "druid"], ranger: ["druid", "wizard", "cleric"], rogue: ["wizard", "druid", "cleric"],
  sorcerer: ["wizard", "cleric", "druid"], warlock: ["wizard", "cleric", "druid"], wizard: ["cleric", "druid", "wizard"],
};

/** Versatile (Human) extra origin feat preference by class. */
export const VERSATILE_PREF: Record<string, string[]> = {
  barbarian: ["savage-attacker", "alert", "skilled"],
  bard: ["skilled", "alert", "magic-initiate"],
  cleric: ["alert", "skilled", "magic-initiate"],
  druid: ["alert", "skilled", "magic-initiate"],
  fighter: ["savage-attacker", "alert", "skilled"],
  monk: ["alert", "skilled", "savage-attacker"],
  paladin: ["savage-attacker", "alert", "skilled"],
  ranger: ["alert", "skilled", "savage-attacker"],
  rogue: ["alert", "skilled", "savage-attacker"],
  sorcerer: ["alert", "magic-initiate", "skilled"],
  warlock: ["alert", "magic-initiate", "skilled"],
  wizard: ["alert", "magic-initiate", "skilled"],
};

/** Fighting Style feat per class (Fighter 1, Paladin 2, Ranger 2). */
export const FIGHTING_STYLE: Record<string, string> = {
  fighter: "great-weapon-fighting",
  "fighter:archer": "archery",
  paladin: "defense",
  ranger: "archery",
};

/** Epic Boon at level 19 by class. */
export const EPIC_BOON: Record<string, string> = {
  barbarian: "boon-of-combat-prowess", bard: "boon-of-spell-recall", cleric: "boon-of-spell-recall",
  druid: "boon-of-spell-recall", fighter: "boon-of-combat-prowess", monk: "boon-of-irresistible-offense",
  paladin: "boon-of-combat-prowess", ranger: "boon-of-combat-prowess", rogue: "boon-of-the-night-spirit",
  sorcerer: "boon-of-spell-recall", warlock: "boon-of-spell-recall", wizard: "boon-of-spell-recall",
};

/** Always-prepared subclass spells: subclass -> class level -> spells. */
export const SUBCLASS_SPELLS: Record<string, Record<number, string[]>> = {
  "life-domain": { 3: ["aid", "bless", "cure-wounds", "lesser-restoration", "spiritual-weapon"], 5: ["mass-healing-word", "revivify"], 7: ["aura-of-life", "death-ward"], 9: ["greater-restoration", "mass-cure-wounds"] },
  "oath-of-devotion": { 3: ["protection-from-evil-and-good", "shield-of-faith"], 5: ["aid", "zone-of-truth"], 9: ["beacon-of-hope", "dispel-magic"], 13: ["freedom-of-movement", "guardian-of-faith"], 17: ["commune", "flame-strike"] },
  "fiend-patron": { 3: ["burning-hands", "command", "scorching-ray", "suggestion"], 5: ["fireball", "stinking-cloud"], 7: ["fire-shield", "wall-of-fire"], 9: ["geas", "insect-plague"] },
  "draconic-sorcery": { 3: ["alter-self", "chromatic-orb", "command", "dragons-breath"], 5: ["fear", "fly"], 7: ["arcane-eye", "charm-monster"], 9: ["legend-lore", "summon-dragon"] },
};

/** Standard languages (SRD Standard Languages table) and a flavor pick per species. */
export const STANDARD_LANGUAGES = ["common-sign-language", "draconic", "dwarvish", "elvish", "giant", "gnomish", "goblin", "halfling", "orc"];
export const SPECIES_LANGUAGE: Record<string, string[]> = {
  dragonborn: ["draconic", "dwarvish"], dwarf: ["dwarvish", "giant"], elf: ["elvish", "common-sign-language"],
  gnome: ["gnomish", "dwarvish"], goliath: ["giant", "dwarvish"], halfling: ["halfling", "elvish"],
  human: ["dwarvish", "elvish"], orc: ["orc", "goblin"], tiefling: ["draconic", "goblin"],
};
export const CLASS_LANGUAGE: Record<string, string> = {
  barbarian: "giant", bard: "elvish", cleric: "dwarvish", druid: "elvish", fighter: "orc", monk: "common-sign-language",
  paladin: "dwarvish", ranger: "goblin", rogue: "common-sign-language", sorcerer: "draconic", warlock: "draconic", wizard: "draconic",
};

export const NON_EVIL_ALIGNMENTS = ["lawful-good", "neutral-good", "chaotic-good", "lawful-neutral", "neutral", "chaotic-neutral"];

/** Lineage / ancestry preference by class for species with sub-options. */
export const LINEAGE_PREF: Record<string, Record<string, string[]>> = {
  elf: {
    default: ["elven-lineage-wood-elf", "elven-lineage-high-elf", "elven-lineage-drow"],
    wizard: ["elven-lineage-high-elf"], sorcerer: ["elven-lineage-high-elf"], bard: ["elven-lineage-high-elf", "elven-lineage-drow"],
    ranger: ["elven-lineage-wood-elf"], druid: ["elven-lineage-wood-elf"], monk: ["elven-lineage-wood-elf"],
    rogue: ["elven-lineage-drow", "elven-lineage-wood-elf"], warlock: ["elven-lineage-drow", "elven-lineage-high-elf"],
  },
  gnome: { default: ["gnomish-lineage-rock-gnome", "gnomish-lineage-forest-gnome"], druid: ["gnomish-lineage-forest-gnome"], ranger: ["gnomish-lineage-forest-gnome"], rogue: ["gnomish-lineage-forest-gnome"] },
  goliath: {
    default: ["giant-ancestry-stones-endurance", "giant-ancestry-fires-burn", "giant-ancestry-hills-tumble", "giant-ancestry-clouds-jaunt", "giant-ancestry-frosts-chill", "giant-ancestry-storms-thunder"],
    barbarian: ["giant-ancestry-stones-endurance", "giant-ancestry-fires-burn"], fighter: ["giant-ancestry-stones-endurance", "giant-ancestry-fires-burn"],
    paladin: ["giant-ancestry-stones-endurance"], rogue: ["giant-ancestry-clouds-jaunt"], monk: ["giant-ancestry-clouds-jaunt", "giant-ancestry-hills-tumble"],
  },
  tiefling: { default: ["fiendish-legacy-infernal", "fiendish-legacy-abyssal", "fiendish-legacy-chthonic"], warlock: ["fiendish-legacy-infernal", "fiendish-legacy-chthonic"], rogue: ["fiendish-legacy-chthonic", "fiendish-legacy-abyssal"] },
  dragonborn: { default: ["draconic-ancestor-red", "draconic-ancestor-blue", "draconic-ancestor-silver", "draconic-ancestor-gold", "draconic-ancestor-bronze", "draconic-ancestor-brass", "draconic-ancestor-black", "draconic-ancestor-green", "draconic-ancestor-white", "draconic-ancestor-copper"] },
};

/** Party role -> candidate classes. */
export const PARTY_ROLES: { role: string; classes: string[] }[] = [
  { role: "frontliner", classes: ["fighter", "paladin", "barbarian"] },
  { role: "healer", classes: ["cleric", "druid", "bard"] },
  { role: "skill expert", classes: ["rogue", "ranger", "bard", "monk"] },
  { role: "arcane caster", classes: ["wizard", "sorcerer", "warlock"] },
  { role: "variety", classes: ["monk", "ranger", "warlock", "sorcerer", "barbarian", "druid", "paladin"] },
];

/** Keyword hints from a human's free-text wishes. */
export const WISH_CLASS: [RegExp, string][] = [
  [/\b(archer|bow|arrows?)\b/i, "ranger"],
  [/\b(ranger|tracker|hunter|beast ?master)\b/i, "ranger"],
  [/\b(paladin|holy (knight|warrior)|oath|crusader)\b/i, "paladin"],
  [/\b(cleric|priest|healer|divine)\b/i, "cleric"],
  [/\b(wizard|mage|spellbook|scholar of magic|arcanist)\b/i, "wizard"],
  [/\b(sorcer\w*|innate magic|bloodline)\b/i, "sorcerer"],
  [/\b(warlock|patron|pact|eldritch)\b/i, "warlock"],
  [/\b(druid|shapeshift\w*|nature magic|wild ?shape)\b/i, "druid"],
  [/\b(bard|minstrel|singer|lute|musician)\b/i, "bard"],
  [/\b(rogue|thief|assassin|sneak\w*|stealth\w*|pickpocket|burglar)\b/i, "rogue"],
  [/\b(monk|martial art\w*|unarmed|fists?)\b/i, "monk"],
  [/\b(barbarian|berserker|rage|rag(e|ing))\b/i, "barbarian"],
  [/\b(fighter|knight|soldier|swordsman|sword ?and ?board|tank|shield)\b/i, "fighter"],
];
export const WISH_SPECIES: [RegExp, string][] = [
  [/\b(dragonborn|dragon[- ]?blood)\b/i, "dragonborn"], [/\b(dwarf|dwarven|dwarvish)\b/i, "dwarf"],
  [/\b(elf|elven|elvish|drow)\b/i, "elf"], [/\b(gnome|gnomish)\b/i, "gnome"], [/\b(goliath|giantkin)\b/i, "goliath"],
  [/\b(halfling|hobbit)\b/i, "halfling"], [/\b(human)\b/i, "human"], [/\b(orc|orcish)\b/i, "orc"], [/\b(tiefling|fiendish|horns?)\b/i, "tiefling"],
];
export const WISH_BACKGROUND: [RegExp, string][] = [
  [/\b(acolyte|temple|monastery|faith|church|devout)\b/i, "acolyte"], [/\b(criminal|thief|smuggler|outlaw|underworld|street)\b/i, "criminal"],
  [/\b(sage|scholar|library|books?|academ\w*|lore)\b/i, "sage"], [/\b(soldier|veteran|army|war|mercenary|guard)\b/i, "soldier"],
];
export const WISH_LINEAGE: [RegExp, string][] = [
  [/\bdrow\b/i, "elven-lineage-drow"], [/\bhigh elf\b/i, "elven-lineage-high-elf"], [/\bwood elf\b/i, "elven-lineage-wood-elf"],
  [/\bforest gnome\b/i, "gnomish-lineage-forest-gnome"], [/\brock gnome\b/i, "gnomish-lineage-rock-gnome"],
  [/\b(red dragon)\b/i, "draconic-ancestor-red"], [/\b(blue dragon)\b/i, "draconic-ancestor-blue"], [/\b(gold dragon)\b/i, "draconic-ancestor-gold"],
  [/\b(silver dragon)\b/i, "draconic-ancestor-silver"], [/\b(infernal)\b/i, "fiendish-legacy-infernal"], [/\b(abyssal)\b/i, "fiendish-legacy-abyssal"], [/\b(chthonic)\b/i, "fiendish-legacy-chthonic"],
];

export interface UsesSpec {
  max: number;
  recharge: "short_rest" | "long_rest" | "dawn" | "none";
}
export interface UsesContext {
  level: number;
  profBonus: number;
  classSpecific: Record<string, number>;
  mods: Record<AbilityName, number>;
}

/** Limited-use features worth tracking on the sheet, keyed by feature/trait index. */
export const USES: Record<string, (ctx: UsesContext) => UsesSpec | undefined> = {
  "barbarian-rage": (c) => ({ max: c.classSpecific.rage_count ?? 2, recharge: "long_rest" }),
  "fighter-second-wind": (c) => ({ max: c.classSpecific.second_wind_uses ?? 2, recharge: "long_rest" }),
  "fighter-action-surge": (c) => ({ max: c.level >= 17 ? 2 : 1, recharge: "short_rest" }),
  "fighter-indomitable": (c) => ({ max: c.level >= 17 ? 3 : c.level >= 13 ? 2 : 1, recharge: "long_rest" }),
  "bard-bardic-inspiration": (c) => ({ max: Math.max(1, c.mods.cha), recharge: c.level >= 5 ? "short_rest" : "long_rest" }),
  "cleric-channel-divinity": (c) => ({ max: c.classSpecific.channel_divinity_charges ?? 2, recharge: "short_rest" }),
  "paladin-channel-divinity": (c) => ({ max: c.classSpecific.channel_divinity_charges ?? 2, recharge: "short_rest" }),
  "cleric-divine-intervention": () => ({ max: 1, recharge: "long_rest" }),
  "druid-wild-shape": (c) => ({ max: c.classSpecific.wild_shape_uses ?? 2, recharge: "short_rest" }),
  "monk-monks-focus": (c) => ({ max: c.classSpecific.focus_points ?? c.level, recharge: "short_rest" }),
  "monk-uncanny-metabolism": () => ({ max: 1, recharge: "long_rest" }),
  "sorcerer-font-of-magic": (c) => ({ max: c.classSpecific.sorcery_points ?? c.level, recharge: "long_rest" }),
  "sorcerer-innate-sorcery": () => ({ max: 2, recharge: "long_rest" }),
  "paladin-lay-on-hands": (c) => ({ max: c.level * 5, recharge: "long_rest" }),
  "rogue-stroke-of-luck": () => ({ max: 1, recharge: "short_rest" }),
  "warlock-magical-cunning": () => ({ max: 1, recharge: "long_rest" }),
  "wizard-arcane-recovery": () => ({ max: 1, recharge: "long_rest" }),
  "ranger-favored-enemy": (c) => ({ max: c.classSpecific.favored_enemies ?? 2, recharge: "long_rest" }),
  "relentless-endurance": () => ({ max: 1, recharge: "long_rest" }),
  "adrenaline-rush": (c) => ({ max: c.profBonus, recharge: "short_rest" }),
  "large-form": (c) => (c.level >= 5 ? { max: 1, recharge: "long_rest" } : undefined),
  "halfling-nimbleness": () => undefined,
};
export function usesForIndex(index: string, ctx: UsesContext): UsesSpec | undefined {
  if (USES[index]) return USES[index](ctx);
  if (index.startsWith("draconic-breath-weapon")) return { max: ctx.profBonus, recharge: "long_rest" };
  if (index.startsWith("giant-ancestry-")) return { max: ctx.profBonus, recharge: "long_rest" };
  if (index.startsWith("lineage-spell-")) return { max: 1, recharge: "long_rest" };
  return undefined;
}

/** Divine Order / Primal Order choice text, keyed by class. */
export const ORDER_CHOICE: Record<string, { martial: string; caster: string }> = {
  cleric: { martial: "Protector", caster: "Thaumaturge" },
  druid: { martial: "Warden", caster: "Magician" },
};
