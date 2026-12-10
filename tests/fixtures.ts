import { CharacterSheet, type CharacterSheetInput } from "../src/rules/schema.js";

export function makeSheet(over: Partial<CharacterSheetInput> = {}): CharacterSheet {
  const base: CharacterSheetInput = {
    id: "test",
    name: "Test",
    controller: "agent",
    species: "human",
    background: "soldier",
    classes: [{ class: "fighter", level: 1 }],
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    proficiencies: { saves: ["str", "con"], skills: ["athletics", "perception"], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple-weapons", "martial-weapons"] },
    hp: { max: 12, current: 12, temp: 0 },
    hitDice: [{ die: 10, total: 1, used: 0 }],
  };
  return CharacterSheet.parse({ ...base, ...over });
}

/** Level 1 human fighter in chain mail with a shield and longsword. */
export function makeFighter(): CharacterSheet {
  return makeSheet({
    id: "brom", name: "Brom",
    equipment: [
      { name: "Chain Mail", srdIndex: "chain-mail", equipped: true },
      { name: "Shield", srdIndex: "shield", equipped: true },
      { name: "Longsword", srdIndex: "longsword", equipped: true },
      { name: "Handaxe", srdIndex: "handaxe", quantity: 2, equipped: false },
    ],
    weaponMasteries: ["longsword"],
    features: [
      { name: "Second Wind", source: "fighter", description: "Bonus action: regain 1d10 + fighter level HP.", uses: { max: 2, used: 0, recharge: "short_rest" } },
      { name: "Action Surge", source: "fighter", description: "Take one additional action.", uses: { max: 1, used: 0, recharge: "short_rest" } },
    ],
    feats: ["alert"],
  });
}

/** Level 5 high elf wizard. */
export function makeWizard(): CharacterSheet {
  return makeSheet({
    id: "elandra", name: "Elandra", species: "elf", lineage: "high-elf", background: "sage",
    classes: [{ class: "wizard", level: 5, subclass: "evoker" }],
    abilities: { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 },
    proficiencies: { saves: ["int", "wis"], skills: ["arcana", "history", "investigation"], weapons: ["simple-weapons"] },
    hp: { max: 32, current: 32, temp: 0 },
    hitDice: [{ die: 6, total: 5, used: 0 }],
    equipment: [{ name: "Quarterstaff", srdIndex: "quarterstaff", equipped: true }],
    spellcasting: {
      ability: "int", cantrips: ["fire-bolt", "mage-hand", "light"], prepared: ["magic-missile", "shield", "misty-step", "fireball"],
      slots: { "1": { max: 4, used: 0 }, "2": { max: 3, used: 0 }, "3": { max: 2, used: 0 } },
    },
    features: [
      { name: "Arcane Recovery", source: "wizard", description: "Recover slots on a short rest.", uses: { max: 1, used: 0, recharge: "long_rest" } },
    ],
  });
}

/** Level 3 halfling rogue with expertise in stealth. */
export function makeRogue(): CharacterSheet {
  return makeSheet({
    id: "pip", name: "Pip", species: "halfling", size: "small", speed: 25, background: "criminal",
    classes: [{ class: "rogue", level: 3, subclass: "thief" }],
    abilities: { str: 8, dex: 17, con: 12, int: 12, wis: 13, cha: 14 },
    proficiencies: { saves: ["dex", "int"], skills: ["stealth", "sleight_of_hand", "acrobatics", "perception"], expertise: ["stealth", "sleight_of_hand"], weapons: ["simple-weapons", "martial-weapons"] },
    hp: { max: 21, current: 21, temp: 0 },
    hitDice: [{ die: 8, total: 3, used: 0 }],
    equipment: [
      { name: "Leather Armor", srdIndex: "leather-armor", equipped: true },
      { name: "Rapier", srdIndex: "rapier", equipped: true },
      { name: "Shortbow", srdIndex: "shortbow", equipped: true },
      { name: "Dagger", srdIndex: "dagger", quantity: 2, equipped: true },
    ],
    weaponMasteries: ["rapier", "shortbow"],
    personality: { traits: ["Quick to smile"], secrets: ["Stole the guild ledger"], goals: ["Clear my name"], voice: "Chirpy", backstory: "Grew up in the docks." },
    notes: "Owes 50 gp to Marla.",
  });
}

/** Level 3 warlock for pact-slot tests. */
export function makeWarlock(): CharacterSheet {
  return makeSheet({
    id: "vex", name: "Vex", species: "tiefling", background: "charlatan",
    classes: [{ class: "warlock", level: 3, subclass: "fiend-patron" }],
    abilities: { str: 10, dex: 14, con: 14, int: 12, wis: 10, cha: 17 },
    proficiencies: { saves: ["wis", "cha"], skills: ["deception", "arcana"], weapons: ["simple-weapons"] },
    hp: { max: 24, current: 24, temp: 0 },
    hitDice: [{ die: 8, total: 3, used: 0 }],
    spellcasting: { ability: "cha", cantrips: ["eldritch-blast"], prepared: ["hex", "armor-of-agathys"], slots: {}, pactSlots: { level: 2, max: 2, used: 0 } },
  });
}
