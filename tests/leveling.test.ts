import { describe, expect, it } from "vitest";
import { applyLevelUp, levelForXp, xpForLevel } from "../src/rules/leveling.js";
import { derive } from "../src/rules/derive.js";
import { makeFighter, makeRogue, makeWarlock, makeWizard } from "./fixtures.js";

describe("levelForXp", () => {
  it("follows the 2024 table", () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(299)).toBe(1);
    expect(levelForXp(300)).toBe(2);
    expect(levelForXp(6_500)).toBe(5);
    expect(levelForXp(354_999)).toBe(19);
    expect(levelForXp(1_000_000)).toBe(20);
    expect(xpForLevel(9)).toBe(48_000);
  });
});

describe("applyLevelUp", () => {
  it("fighter 1 -> 2: average HP, hit dice, features", () => {
    const r = applyLevelUp(makeFighter(), { class: "fighter" });
    expect(r.classLevel).toBe(2);
    expect(r.hpGained).toBe(6 + 2);
    expect(r.sheet.hp).toEqual({ max: 20, current: 20, temp: 0 });
    expect(r.sheet.hitDice).toEqual([{ die: 10, total: 2, used: 0 }]);
    // Action Surge is already on the fixture sheet (with uses), so only Tactical Mind is new.
    expect(r.featuresAdded.map((f) => f.name)).toEqual(["Tactical Mind"]);
    expect(r.sheet.features.find((f) => f.name === "Tactical Mind")!.description).toBe("See SRD");
    expect(r.sheet.features.filter((f) => f.name === "Action Surge")).toHaveLength(1);
    expect(r.sheet.features.find((f) => f.name === "Action Surge")!.uses).toBeDefined();
    expect(r.pending).toEqual([]);
  });
  it("uses a provided roll and reports subclass at 3, ASI at 4 (fighter also 6)", () => {
    let s = applyLevelUp(makeFighter(), { class: "fighter", hpRoll: 10 }).sheet;
    expect(s.hp.max).toBe(24);
    const three = applyLevelUp(s, { class: "fighter" });
    expect(three.pending.some((p) => /subclass/.test(p))).toBe(true);
    s = applyLevelUp(three.sheet, { class: "fighter", choices: { subclass: "champion" } }).sheet;
    expect(s.classes[0].subclass).toBe("champion");
    expect(s.classes[0].level).toBe(4);
    const four = applyLevelUp(three.sheet, { class: "fighter" });
    expect(four.pending.some((p) => /Ability Score Improvement/.test(p))).toBe(true);
    const withAsi = applyLevelUp(three.sheet, { class: "fighter", choices: { abilityIncreases: { str: 2 } } });
    expect(withAsi.sheet.abilities.str).toBe(18);
    expect(withAsi.pending.some((p) => /Ability Score/.test(p))).toBe(false);
    let f = withAsi.sheet;
    f = applyLevelUp(f, { class: "fighter" }).sheet; // 5
    const six = applyLevelUp(f, { class: "fighter" });
    expect(six.pending.some((p) => /Ability Score Improvement/.test(p))).toBe(true);
    expect(() => applyLevelUp(makeFighter(), { class: "fighter", hpRoll: 11 })).toThrow();
  });
  it("rogue gets ASI at 10, epic boon at 19", () => {
    let s = makeRogue();
    for (let i = 3; i < 9; i++) s = applyLevelUp(s, { class: "rogue" }).sheet;
    const ten = applyLevelUp(s, { class: "rogue" });
    expect(ten.classLevel).toBe(10);
    expect(ten.pending.some((p) => /Ability Score Improvement/.test(p))).toBe(true);
    s = ten.sheet;
    for (let i = 10; i < 18; i++) s = applyLevelUp(s, { class: "rogue" }).sheet;
    const nineteen = applyLevelUp(s, { class: "rogue" });
    expect(nineteen.pending.some((p) => /Epic Boon/.test(p))).toBe(true);
    expect(derive(nineteen.sheet).proficiencyBonus).toBe(6);
    const twenty = applyLevelUp(nineteen.sheet, { class: "rogue", choices: { feat: "boon-of-fate" } });
    expect(twenty.totalLevel).toBe(20);
    expect(() => applyLevelUp(twenty.sheet, { class: "rogue" })).toThrow(/level 20/);
  });
  it("wizard 5 -> 6 updates slots, preserving used", () => {
    const w = makeWizard();
    w.spellcasting!.slots["3"].used = 1;
    const r = applyLevelUp(w, { class: "wizard" });
    expect(r.sheet.spellcasting!.slots).toEqual({
      "1": { max: 4, used: 0 }, "2": { max: 3, used: 0 }, "3": { max: 3, used: 1 },
    });
    expect(r.hpGained).toBe(4 + 2);
  });
  it("multiclassing into a caster creates spellcasting and uses multiclass slots", () => {
    const r = applyLevelUp(makeFighter(), { class: "cleric" });
    expect(r.sheet.classes).toEqual([{ class: "fighter", level: 1 }, { class: "cleric", level: 1 }]);
    expect(r.sheet.hitDice).toEqual([{ die: 10, total: 1, used: 0 }, { die: 8, total: 1, used: 0 }]);
    expect(r.sheet.spellcasting!.ability).toBe("wis");
    expect(r.sheet.spellcasting!.slots).toEqual({ "1": { max: 2, used: 0 } });
    expect(r.hpGained).toBe(5 + 2);
  });
  it("warlock pact slots advance", () => {
    let w = makeWarlock();
    w = applyLevelUp(w, { class: "warlock" }).sheet;
    const five = applyLevelUp(w, { class: "warlock" });
    expect(five.sheet.spellcasting!.pactSlots).toEqual({ level: 3, max: 2, used: 0 });
    expect(five.sheet.spellcasting!.slots).toEqual({});
  });
  it("rejects unknown classes", () => {
    expect(() => applyLevelUp(makeFighter(), { class: "artificer" })).toThrow(/Unknown class/);
  });
});
