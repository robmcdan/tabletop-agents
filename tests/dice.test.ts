import { describe, expect, it } from "vitest";
import { averageRoll, formatRoll, mulberry32, parseDice, roll } from "../src/rules/dice.js";

/** rng returning fractions that map to the given faces, in order, on a die of the given size. */
const faceRng = (die: number, ...faces: number[]) => {
  let i = 0;
  return () => (faces[i++ % faces.length] - 0.5) / die;
};

describe("parseDice", () => {
  it("parses simple forms", () => {
    expect(parseDice("d20")).toEqual({ expr: "d20", terms: [{ count: 1, die: 20, sign: 1 }], modifier: 0 });
    expect(parseDice("1d20+5").modifier).toBe(5);
    expect(parseDice(" 2d6 + 3 ").terms[0]).toEqual({ count: 2, die: 6, sign: 1 });
  });
  it("parses keep/drop and multiple terms", () => {
    expect(parseDice("4d6kh3").terms[0].keep).toEqual({ mode: "kh", n: 3 });
    expect(parseDice("4d6dl1").terms[0].keep).toEqual({ mode: "dl", n: 1 });
    const p = parseDice("1d8+1d6-2");
    expect(p.terms).toHaveLength(2);
    expect(p.modifier).toBe(-2);
    expect(parseDice("5")).toEqual({ expr: "5", terms: [], modifier: 5 });
    expect(parseDice("-1d4").terms[0].sign).toBe(-1);
  });
  it("rejects garbage", () => {
    expect(() => parseDice("")).toThrow();
    expect(() => parseDice("1d")).toThrow();
    expect(() => parseDice("d20x")).toThrow();
    expect(() => parseDice("4d6kh5")).toThrow();
  });
});

describe("roll", () => {
  it("is deterministic with mulberry32", () => {
    const a = roll("3d6+2", { rng: mulberry32(42) });
    const b = roll("3d6+2", { rng: mulberry32(42) });
    expect(a).toEqual(b);
    expect(a.rolls[0].results).toHaveLength(3);
    expect(a.total).toBe(a.rolls[0].results.reduce((s, v) => s + v, 0) + 2);
  });
  it("stays within die bounds", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 200; i++) {
      const r = roll("1d6", { rng });
      expect(r.total).toBeGreaterThanOrEqual(1);
      expect(r.total).toBeLessThanOrEqual(6);
    }
  });
  it("keeps highest / drops lowest", () => {
    const r = roll("4d6kh3", { rng: faceRng(6, 1, 5, 3, 6) });
    expect(r.rolls[0].kept.sort()).toEqual([3, 5, 6]);
    expect(r.rolls[0].dropped).toEqual([1]);
    expect(r.total).toBe(14);
    const d = roll("4d6dl1", { rng: faceRng(6, 2, 2, 4, 1) });
    expect(d.rolls[0].dropped).toEqual([1]);
    expect(d.total).toBe(8);
    const kl = roll("2d20kl1", { rng: faceRng(20, 15, 3) });
    expect(kl.total).toBe(3);
  });
  it("applies advantage and disadvantage to the single d20 and reports natural", () => {
    const adv = roll("1d20+5", { advantage: true, rng: faceRng(20, 4, 17) });
    expect(adv.rolls[0].results).toEqual([4, 17]);
    expect(adv.rolls[0].kept).toEqual([17]);
    expect(adv.natural).toBe(17);
    expect(adv.total).toBe(22);
    const dis = roll("d20", { disadvantage: true, rng: faceRng(20, 4, 17) });
    expect(dis.natural).toBe(4);
    const both = roll("d20", { advantage: true, disadvantage: true, rng: faceRng(20, 4, 17) });
    expect(both.rolls[0].results).toEqual([4]);
    expect(both.natural).toBe(4);
  });
  it("flags criticals", () => {
    expect(roll("1d20+3", { rng: faceRng(20, 20) }).critical).toBe("hit");
    expect(roll("1d20+3", { rng: faceRng(20, 1) }).critical).toBe("miss");
    expect(roll("1d20+3", { rng: faceRng(20, 10) }).critical).toBeUndefined();
    expect(roll("2d20", { rng: faceRng(20, 20, 20) }).natural).toBeUndefined();
    expect(roll("1d8", { rng: faceRng(8, 8) }).natural).toBeUndefined();
  });
  it("handles negative terms and constants only", () => {
    const r = roll("1d20-1d4+2", { rng: faceRng(20, 10, 2) });
    // second term is a d4; faceRng uses die 20 for both so recompute expected from results
    const d20 = r.rolls[0].kept[0];
    const d4 = r.rolls[1].kept[0];
    expect(r.rolls[1].negative).toBe(true);
    expect(r.total).toBe(d20 - d4 + 2);
    expect(roll("7").total).toBe(7);
  });
});

describe("formatRoll", () => {
  it("formats compactly", () => {
    const r = roll("1d20+5", { rng: faceRng(20, 14) });
    expect(formatRoll(r)).toBe("1d20+5: [14]+5 = 19");
    const adv = roll("1d20+5", { advantage: true, rng: faceRng(20, 14, 3) });
    expect(formatRoll(adv)).toBe("1d20+5 (adv): [14, (3)]+5 = 19");
    const multi = roll("2d6+1d4", { rng: faceRng(6, 3, 4, 2) });
    expect(formatRoll(multi)).toMatch(/^2d6\+1d4: \[3, 4\]\+\[\d\] = \d+$/);
    expect(formatRoll(roll("3"))).toBe("3: 3 = 3");
  });
});

describe("averageRoll", () => {
  it("computes averages", () => {
    expect(averageRoll("2d6+3")).toBe(10);
    expect(averageRoll("1d10")).toBe(5.5);
  });
});
