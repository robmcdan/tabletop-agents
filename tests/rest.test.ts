import { describe, expect, it } from "vitest";
import { longRest, shortRest } from "../src/rules/rest.js";
import { applyDamage, addTempHp } from "../src/rules/combat.js";
import { spendSlot, useFeature, setExhaustion } from "../src/rules/resources.js";
import { makeFighter, makeWarlock, makeWizard } from "./fixtures.js";

const faceRng = (die: number, ...faces: number[]) => {
  let i = 0;
  return () => (faces[i++ % faces.length] - 0.5) / die;
};

describe("shortRest", () => {
  it("spends hit dice (die + Con, min 1) and restores short-rest features", () => {
    let s = applyDamage(makeFighter(), 9).sheet; // 3/12
    s = useFeature(s, "Second Wind");
    s = useFeature(s, "Action Surge");
    const r = shortRest(s, { hitDiceToSpend: 1, rng: faceRng(10, 4) });
    expect(r.diceSpent).toEqual([{ die: 10, roll: 4, healed: 6 }]);
    expect(r.sheet.hp.current).toBe(9);
    expect(r.sheet.hitDice[0].used).toBe(1);
    expect(r.featuresRestored).toEqual(["Second Wind", "Action Surge"]);
    expect(r.sheet.features.every((f) => f.uses!.used === 0)).toBe(true);
  });
  it("stops at max HP and heals at least 1 with a bad Con", () => {
    const w = makeWizard();
    w.abilities.con = 3; // -4
    const hurt = applyDamage(w, 10).sheet;
    const r = shortRest(hurt, { hitDiceToSpend: 5, rng: faceRng(6, 1, 1, 6, 6, 6) });
    expect(r.diceSpent[0].healed).toBe(1);
    expect(r.sheet.hp.current).toBeLessThanOrEqual(r.sheet.hp.max);
  });
  it("restores pact slots but not regular slots", () => {
    const wl = spendSlot(makeWarlock(), 2);
    const r = shortRest(wl, {});
    expect(r.pactSlotsRestored).toBe(1);
    expect(r.sheet.spellcasting!.pactSlots!.used).toBe(0);
    const wiz = spendSlot(makeWizard(), 1);
    expect(shortRest(wiz, {}).sheet.spellcasting!.slots["1"].used).toBe(1);
  });
  it("fails without hit dice or at 0 HP", () => {
    const s = applyDamage(makeFighter(), 5).sheet;
    s.hitDice[0].used = 1;
    expect(() => shortRest(s, { hitDiceToSpend: 1 })).toThrow(/no hit dice/i);
    expect(() => shortRest(applyDamage(makeFighter(), 12).sheet, {})).toThrow(/1 HP/);
  });
});

describe("longRest", () => {
  it("restores HP, all hit dice, slots, features; temp HP end; exhaustion -1", () => {
    let w = makeWizard();
    w.hitDice[0].used = 4;
    w = applyDamage(w, 20).sheet;
    w = addTempHp(w, 5).sheet;
    w = spendSlot(spendSlot(w, 1), 3);
    w = useFeature(w, "Arcane Recovery");
    w = setExhaustion(w, 3);
    w.spellcasting!.concentratingOn = "mage-armor";
    const r = longRest(w);
    expect(r.sheet.hp).toEqual({ max: 32, current: 32, temp: 0 });
    expect(r.tempHpLost).toBe(5);
    expect(r.hitDiceRegained).toBe(4);
    expect(r.sheet.hitDice[0].used).toBe(0);
    expect(Object.values(r.sheet.spellcasting!.slots).every((s) => s.used === 0)).toBe(true);
    expect(r.sheet.spellcasting!.concentratingOn).toBeUndefined();
    expect(r.featuresRestored).toEqual(["Arcane Recovery"]);
    expect(r.sheet.exhaustion).toBe(2);
    expect(r.exhaustionRemoved).toBe(true);
  });
  it("restores pact slots and requires 1 HP", () => {
    const wl = spendSlot(spendSlot(makeWarlock(), 2), 2);
    expect(longRest(wl).sheet.spellcasting!.pactSlots!.used).toBe(0);
    expect(() => longRest(applyDamage(makeFighter(), 12).sheet)).toThrow();
  });
  it("leaves features with recharge none alone", () => {
    const f = makeFighter();
    f.features.push({ name: "Wish", source: "item", description: "once", uses: { max: 1, used: 1, recharge: "none" } });
    const r = longRest(f);
    expect(r.sheet.features.find((x) => x.name === "Wish")!.uses!.used).toBe(1);
  });
});
