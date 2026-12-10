import { describe, expect, it } from "vitest";
import { derive, expectedMaxHp, expectedSlots, renderSheet, renderSheetPublic } from "../src/rules/derive.js";
import { makeFighter, makeRogue, makeSheet, makeWarlock, makeWizard } from "./fixtures.js";

describe("derive: fighter", () => {
  const sheet = makeFighter();
  const d = derive(sheet);
  it("computes AC 18 from chain mail + shield (no Dex)", () => {
    expect(d.ac).toBe(18);
    expect(d.acSource).toBe("Chain Mail + Shield");
  });
  it("computes modifiers, saves, skills and passives", () => {
    expect(d.abilityMods).toEqual({ str: 3, dex: 2, con: 2, int: 0, wis: 1, cha: -1 });
    expect(d.proficiencyBonus).toBe(2);
    expect(d.saves.str).toBe(5);
    expect(d.saves.dex).toBe(2);
    expect(d.skills.athletics).toBe(5);
    expect(d.skills.perception).toBe(3);
    expect(d.passive.perception).toBe(13);
    expect(d.passive.investigation).toBe(10);
  });
  it("adds proficiency to initiative with the Alert feat", () => {
    expect(d.initiative).toBe(4);
    expect(derive(makeSheet({ feats: [] })).initiative).toBe(2);
  });
  it("summarizes equipped weapons with mastery", () => {
    expect(d.attacks).toHaveLength(1);
    const ls = d.attacks[0];
    expect(ls.toHit).toBe("+5");
    expect(ls.damage).toBe("1d8+3 slashing");
    expect(ls.versatileDamage).toBe("1d10+3 slashing");
    expect(ls.mastery).toBe("Sap");
  });
  it("expected max HP and carrying capacity", () => {
    expect(expectedMaxHp(sheet)).toBe(12);
    expect(d.expectedMaxHp).toBe(12);
    expect(d.carryingCapacity).toBe(240);
    expect(d.warnings).toEqual([]);
  });
  it("no spellcasting", () => {
    expect(d.spellSaveDc).toBeUndefined();
    expect(d.expectedSlots).toEqual({});
  });
});

describe("derive: wizard", () => {
  const sheet = makeWizard();
  const d = derive(sheet);
  it("level 5 slots are 4/3/2", () => {
    expect(d.expectedSlots).toEqual({ "1": 4, "2": 3, "3": 2 });
    expect(d.warnings).toEqual([]);
  });
  it("spell DC and attack", () => {
    expect(d.proficiencyBonus).toBe(3);
    expect(d.spellSaveDc).toBe(15);
    expect(d.spellAttackBonus).toBe(7);
  });
  it("unarmored AC and quarterstaff", () => {
    expect(d.ac).toBe(12);
    expect(d.attacks[0].damage).toBe("1d6-1 bludgeoning");
    expect(d.attacks[0].mastery).toBeUndefined();
  });
  it("expected HP for level 5 d6 con+2 is 6+2 + 4*(4+2) = 32", () => {
    expect(expectedMaxHp(sheet)).toBe(32);
  });
  it("warns when slots drift", () => {
    const drifted = makeWizard();
    drifted.spellcasting!.slots["3"].max = 1;
    expect(derive(drifted).warnings.some((w) => w.includes("Level 3 slots"))).toBe(true);
  });
});

describe("derive: rogue", () => {
  const sheet = makeRogue();
  const d = derive(sheet);
  it("expertise doubles proficiency", () => {
    expect(d.skills.stealth).toBe(3 + 4);
    expect(d.skills.sleight_of_hand).toBe(7);
    expect(d.skills.acrobatics).toBe(5);
    expect(d.skills.athletics).toBe(-1);
  });
  it("finesse picks Dex; ranged uses Dex; thrown dagger finesse", () => {
    const byName = Object.fromEntries(d.attacks.map((a) => [a.index, a]));
    expect(byName.rapier.ability).toBe("dex");
    expect(byName.rapier.toHit).toBe("+5");
    expect(byName.shortbow.damage).toBe("1d6+3 piercing");
    expect(byName.shortbow.range).toBe("80/320 ft");
    expect(byName.dagger.ability).toBe("dex");
    expect(byName.dagger.mastery).toBeUndefined();
  });
  it("leather armor AC 11 + dex", () => {
    expect(d.ac).toBe(14);
  });
  it("small size carrying capacity", () => {
    expect(d.carryingCapacity).toBe(120);
  });
});

describe("derive: unarmored defense and other AC options", () => {
  it("barbarian 10+dex+con, shield allowed", () => {
    const b = makeSheet({ classes: [{ class: "barbarian", level: 1 }], equipment: [{ name: "Shield", equipped: true }], hitDice: [{ die: 12, total: 1, used: 0 }] });
    expect(derive(b).ac).toBe(10 + 2 + 2 + 2);
  });
  it("monk 10+dex+wis, not with shield", () => {
    const m = makeSheet({ classes: [{ class: "monk", level: 1 }], abilities: { str: 10, dex: 16, con: 12, int: 10, wis: 16, cha: 10 }, hitDice: [{ die: 8, total: 1, used: 0 }] });
    expect(derive(m).ac).toBe(16);
    const withShield = makeSheet({ ...m, equipment: [{ name: "Shield", equipped: true }] });
    expect(derive(withShield).ac).toBe(15);
  });
  it("draconic sorcery 10+dex+cha", () => {
    const s = makeSheet({ classes: [{ class: "sorcerer", level: 3, subclass: "draconic-sorcery" }], abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 18 }, hitDice: [{ die: 6, total: 3, used: 0 }], hp: { max: 23, current: 23 } });
    expect(derive(s).ac).toBe(16);
    expect(expectedMaxHp(s)).toBe(8 + 2 * 6 + 3);
  });
  it("medium armor caps Dex at 2 and acOverride wins", () => {
    const s = makeSheet({ abilities: { str: 10, dex: 18, con: 10, int: 10, wis: 10, cha: 10 }, equipment: [{ name: "Breastplate", equipped: true }] });
    expect(derive(s).ac).toBe(16);
    expect(derive(makeSheet({ acOverride: 21 })).ac).toBe(21);
  });
  it("heavy armor without Strength slows and exhaustion slows", () => {
    const s = makeSheet({ abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, equipment: [{ name: "Plate Armor", equipped: true }], exhaustion: 2 });
    expect(derive(s).speed).toBe(30 - 10 - 10);
  });
});

describe("expectedSlots multiclass", () => {
  it("adds full levels and half (round up) paladin levels", () => {
    const s = makeSheet({ classes: [{ class: "sorcerer", level: 3 }, { class: "ranger", level: 4 }] });
    expect(expectedSlots(s).slots).toEqual({ "1": 4, "2": 3, "3": 2 });
  });
  it("warlock pact slots are separate", () => {
    const w = makeWarlock();
    expect(expectedSlots(w)).toEqual({ slots: {}, pact: { level: 2, count: 2 } });
    expect(derive(w).warnings).toEqual([]);
  });
});

describe("render", () => {
  it("full sheet includes secrets, public does not", () => {
    const sheet = makeRogue();
    const full = renderSheet(sheet);
    const pub = renderSheetPublic(sheet);
    expect(full).toContain("Stole the guild ledger");
    expect(full).toContain("Owes 50 gp");
    expect(full).toContain("AC 14");
    expect(full).toContain("Stealth +7**");
    expect(pub).not.toContain("Stole the guild ledger");
    expect(pub).not.toContain("Owes 50 gp");
    expect(pub).not.toContain("Chirpy");
    expect(pub).toContain("Grew up in the docks");
  });
});
