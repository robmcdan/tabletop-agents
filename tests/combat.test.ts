import { describe, expect, it } from "vitest";
import {
  addTempHp, applyDamage, attackRoll, conditionEffects, deathSave, heal, isDead, rollDamage,
} from "../src/rules/combat.js";
import { makeFighter } from "./fixtures.js";

const faceRng = (die: number, ...faces: number[]) => {
  let i = 0;
  return () => (faces[i++ % faces.length] - 0.5) / die;
};

describe("attackRoll", () => {
  it("nat 20 always hits and crits", () => {
    const r = attackRoll({ bonus: -5, targetAc: 30, rng: faceRng(20, 20) });
    expect(r.hit).toBe(true);
    expect(r.critical).toBe(true);
    expect(r.outcome).toBe("critical hit");
  });
  it("nat 1 always misses", () => {
    const r = attackRoll({ bonus: 20, targetAc: 5, rng: faceRng(20, 1) });
    expect(r.hit).toBe(false);
    expect(r.outcome).toBe("automatic miss");
  });
  it("compares total to AC and honours advantage", () => {
    expect(attackRoll({ bonus: 5, targetAc: 15, rng: faceRng(20, 10) }).hit).toBe(true);
    expect(attackRoll({ bonus: 5, targetAc: 16, rng: faceRng(20, 10) }).hit).toBe(false);
    const adv = attackRoll({ bonus: 0, targetAc: 15, advantage: true, rng: faceRng(20, 3, 18) });
    expect(adv.natural).toBe(18);
    expect(adv.hit).toBe(true);
    expect(attackRoll({ bonus: 2, rng: faceRng(20, 10) }).outcome).toBe("unresolved");
  });
});

describe("rollDamage", () => {
  it("doubles dice but not the modifier on a crit", () => {
    const r = rollDamage("1d8+3", { critical: true, rng: faceRng(8, 5, 6) });
    expect(r.expr).toBe("2d8+3");
    expect(r.roll.rolls[0].results).toEqual([5, 6]);
    expect(r.total).toBe(14);
  });
  it("applies resistance (halve, round down) then vulnerability (double), immunity zeroes", () => {
    expect(rollDamage("7", { resistance: true }).total).toBe(3);
    expect(rollDamage("7", { vulnerability: true }).total).toBe(14);
    expect(rollDamage("7", { resistance: true, vulnerability: true }).total).toBe(6);
    expect(rollDamage("7", { immunity: true, vulnerability: true }).total).toBe(0);
  });
});

describe("applyDamage / heal / temp HP", () => {
  it("temp HP absorbs first", () => {
    const s = addTempHp(makeFighter(), 5).sheet;
    const r = applyDamage(s, 7, { type: "fire" });
    expect(r.tempLost).toBe(5);
    expect(r.hpLost).toBe(2);
    expect(r.sheet.hp).toEqual({ max: 12, current: 10, temp: 0 });
    expect(r.message).toContain("fire");
  });
  it("dropping to 0 adds Unconscious and resets death saves", () => {
    const s = makeFighter();
    s.deathSaves = { successes: 1, failures: 1 };
    const r = applyDamage(s, 12);
    expect(r.droppedToZero).toBe(true);
    expect(r.dead).toBe(false);
    expect(r.sheet.hp.current).toBe(0);
    expect(r.sheet.conditions).toContain("unconscious");
    expect(r.sheet.deathSaves).toEqual({ successes: 0, failures: 0 });
  });
  it("massive damage kills", () => {
    const r = applyDamage(makeFighter(), 12 + 12);
    expect(r.dead).toBe(true);
    expect(isDead(r.sheet)).toBe(true);
    expect(applyDamage(makeFighter(), 23).dead).toBe(false);
  });
  it("damage at 0 HP adds failures (two on a crit) and kills at max HP", () => {
    const down = applyDamage(makeFighter(), 12).sheet;
    const one = applyDamage(down, 3);
    expect(one.deathSaveFailures).toBe(1);
    expect(one.sheet.deathSaves.failures).toBe(1);
    const two = applyDamage(one.sheet, 3, { critical: true });
    expect(two.sheet.deathSaves.failures).toBe(3);
    expect(two.dead).toBe(true);
    expect(applyDamage(down, 12).dead).toBe(true);
  });
  it("heal caps at max, clears unconscious and resets death saves", () => {
    const down = applyDamage(makeFighter(), 12).sheet;
    down.deathSaves.failures = 2;
    const h = heal(down, 100);
    expect(h.healed).toBe(12);
    expect(h.regainedConsciousness).toBe(true);
    expect(h.sheet.conditions).not.toContain("unconscious");
    expect(h.sheet.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(() => heal(applyDamage(makeFighter(), 50).sheet, 5)).toThrow(/dead/);
  });
  it("temp HP takes the higher value", () => {
    const a = addTempHp(makeFighter(), 10).sheet;
    expect(addTempHp(a, 12).sheet.hp.temp).toBe(12);
    expect(addTempHp(a, 8).sheet.hp.temp).toBe(10);
  });
  it("rejects bad input", () => {
    expect(() => applyDamage(makeFighter(), -1)).toThrow();
    expect(() => applyDamage(makeFighter(), 1.5)).toThrow();
  });
});

describe("deathSave", () => {
  const down = () => applyDamage(makeFighter(), 12).sheet;
  it("10+ succeeds, under 10 fails", () => {
    expect(deathSave(down(), 10).sheet.deathSaves.successes).toBe(1);
    expect(deathSave(down(), 9).sheet.deathSaves.failures).toBe(1);
  });
  it("1 is two failures, 20 regains 1 HP", () => {
    const one = deathSave(down(), 1);
    expect(one.sheet.deathSaves.failures).toBe(2);
    const twenty = deathSave(down(), 20);
    expect(twenty.sheet.hp.current).toBe(1);
    expect(twenty.sheet.conditions).not.toContain("unconscious");
  });
  it("three successes stabilize and reset counts; three failures kill", () => {
    let s = down();
    s = deathSave(s, 12).sheet;
    s = deathSave(s, 15).sheet;
    const r = deathSave(s, 11);
    expect(r.stable).toBe(true);
    expect(r.sheet.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(r.sheet.hp.current).toBe(0);
    let f = down();
    f = deathSave(f, 2).sheet;
    const dead = deathSave(f, 1);
    expect(dead.dead).toBe(true);
    expect(() => deathSave(makeFighter(), 10)).toThrow(/does not need/);
  });
});

describe("conditionEffects", () => {
  it("has text for every condition and exhaustion", () => {
    for (const c of ["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious", "exhaustion"]) {
      expect(conditionEffects(c).length).toBeGreaterThan(20);
    }
    expect(conditionEffects("Exhaustion")).toContain("2 x");
    expect(() => conditionEffects("sleepy")).toThrow();
  });
});
