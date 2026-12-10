import { describe, expect, it } from "vitest";
import { loadSrd } from "../src/srd/index.js";
import { CharacterSheet } from "../src/rules/schema.js";
import { generateCharacter, generateParty, randomName, baseAbilityScores, pointBuyCost, resolveLineage } from "../src/chargen/index.js";
import { generateNpc, renderNpc, ROLE_STATBLOCKS } from "../src/chargen/npc.js";
import { CLASSES, LOADOUT, MAGIC_INITIATE, SUBCLASS_SPELLS, MYSTIC_ARCANUM } from "../src/chargen/tables.js";
import { classSpells, classLevelRow } from "../src/chargen/srd.js";
import { chargenTools, summarizeSheet } from "../src/tools/chargen.js";

/** mulberry32: tiny seedable PRNG so every test is reproducible. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const srd = loadSrd();

describe("generateCharacter: one of each class at level 1", () => {
  for (const cls of CLASSES) {
    it(`${cls} parses, has hit die HP, and level 1 features`, () => {
      const sheet = generateCharacter(srd, { class: cls, controller: "agent", rng: seeded(7) });
      expect(() => CharacterSheet.parse(sheet)).not.toThrow();
      expect(sheet.classes[0].class).toBe(cls);
      expect(sheet.classes[0].level).toBe(1);
      const die = sheet.hitDice[0].die;
      const conMod = Math.floor((sheet.abilities.con - 10) / 2);
      const toughness = sheet.species === "dwarf" ? 1 : 0;
      expect(sheet.hp.max).toBe(die + conMod + toughness);
      expect(sheet.hitDice[0].total).toBe(1);
      expect(sheet.features.some((f) => f.source === "class")).toBe(true);
      expect(sheet.features.some((f) => f.source === "species")).toBe(true);
      expect(sheet.feats.length).toBeGreaterThanOrEqual(1);
      expect(sheet.proficiencies.saves).toHaveLength(2);
      expect(sheet.proficiencies.languages).toContain("common");
      expect(sheet.proficiencies.languages.length).toBeGreaterThanOrEqual(3);
      expect(sheet.equipment.length).toBeGreaterThan(0);
      expect(sheet.personality.traits).toHaveLength(2);
      expect(sheet.personality.goals).toHaveLength(2);
      expect(sheet.personality.backstory).toBe("");
      expect(sheet.personality.voice).toBe("");
      expect(sheet.personality.secrets).toEqual([]);
      expect(sheet.personality.appearance.length).toBeGreaterThan(20);
      // Every feature carries rules text.
      for (const f of sheet.features) expect(f.description.length).toBeGreaterThan(0);
    });
  }
});

describe("class specifics", () => {
  it("fighter has 3 weapon masteries, chain mail equipped, and a fighting style feat", () => {
    const f = generateCharacter(srd, { class: "fighter", species: "human", background: "soldier", controller: "agent", rng: seeded(1) });
    expect(f.weaponMasteries).toHaveLength(3);
    const armor = f.equipment.find((i) => i.srdIndex === "chain-mail");
    expect(armor?.equipped).toBe(true);
    expect(f.equipment.find((i) => i.srdIndex === "greatsword")?.equipped).toBe(true);
    expect(f.feats).toContain("great-weapon-fighting");
    expect(f.coins.gp).toBeGreaterThan(0);
    expect(f.proficiencies.armor).toEqual(expect.arrayContaining(["light-armor", "medium-armor", "heavy-armor", "shields"]));
  });

  it("wizard has 3 cantrips, slots {1: 2}, a 6-spell spellbook, and 4 prepared", () => {
    const w = generateCharacter(srd, { class: "wizard", species: "dwarf", background: "sage", controller: "agent", rng: seeded(2) });
    expect(w.spellcasting?.ability).toBe("int");
    const classCantrips = w.spellcasting!.cantrips.filter((c) => !isMagicInitiateCantrip(w, c));
    expect(classCantrips.length).toBe(3);
    expect(w.spellcasting?.slots).toEqual({ "1": { max: 2, used: 0 } });
    expect(w.spellcasting?.prepared).toHaveLength(4);
    const book = w.equipment.find((i) => i.srdIndex === "spellbook");
    expect(book?.notes?.split(",").length).toBe(6);
    // Sage gives Magic Initiate (Wizard list): the level 1 spell is always prepared.
    expect(w.feats).toContain("magic-initiate");
    expect(w.spellcasting!.alwaysPrepared.length).toBeGreaterThanOrEqual(1);
  });

  it("cleric prepared spell count equals the 2024 class table", () => {
    const c = generateCharacter(srd, { class: "cleric", species: "halfling", background: "criminal", controller: "agent", rng: seeded(3) });
    const row = classLevelRow(srd, "cleric", 1)!;
    expect(c.spellcasting?.prepared).toHaveLength(row.spellcasting.prepared_spells);
    expect(c.spellcasting?.cantrips.length).toBeGreaterThanOrEqual(row.spellcasting.cantrips_known);
    expect(c.spellcasting?.ability).toBe("wis");
    expect(c.equipment.find((i) => i.srdIndex === "shield")?.equipped).toBe(true);
    expect(c.equipment.some((i) => i.srdIndex === "amulet")).toBe(true); // holy symbol resolved from category
  });

  it("human gets two origin feats (background + Versatile)", () => {
    const h = generateCharacter(srd, { class: "rogue", species: "human", background: "criminal", controller: "human", rng: seeded(4) });
    const origin = h.feats.filter((f) => srd.get<any>("feats", f)?.type === "origin");
    expect(origin).toHaveLength(2);
    expect(new Set(origin).size).toBe(2);
    expect(h.controller).toBe("human");
    expect(h.proficiencies.expertise).toHaveLength(2);
    expect(h.proficiencies.languages).toContain("thieves-cant");
  });

  it("background bonuses sum to +3 over the standard array", () => {
    for (const bg of ["acolyte", "criminal", "sage", "soldier"]) {
      const s = generateCharacter(srd, { class: "paladin", species: "goliath", background: bg, controller: "agent", rng: seeded(5) });
      const total = Object.values(s.abilities).reduce((a, b) => a + b, 0);
      expect(total).toBe(15 + 14 + 13 + 12 + 10 + 8 + 3);
      expect(Math.max(...Object.values(s.abilities))).toBeLessThanOrEqual(20);
    }
  });

  it("point buy spends exactly 27 points; standard array also costs 27", () => {
    expect(pointBuyCost(baseAbilityScores("pointbuy", "wizard", seeded(6)))).toBe(27);
    expect(pointBuyCost(baseAbilityScores("standard", "wizard", seeded(6)))).toBe(27);
    const s = generateCharacter(srd, { class: "wizard", method: "pointbuy", background: "sage", controller: "agent", rng: seeded(6) });
    expect(Object.values(s.abilities).reduce((a, b) => a + b, 0)).toBe(15 + 14 + 14 + 12 + 8 + 8 + 3);
  });

  it("rolled scores stay within 3..18 before bonuses and the sheet validates", () => {
    const s = generateCharacter(srd, { class: "barbarian", method: "roll", controller: "agent", rng: seeded(99) });
    for (const v of Object.values(s.abilities)) {
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(20);
    }
  });

  it("warlock uses pact slots and eldritch blast", () => {
    const w = generateCharacter(srd, { class: "warlock", species: "tiefling", controller: "agent", rng: seeded(8) });
    expect(w.spellcasting?.pactSlots).toEqual({ level: 1, max: 1, used: 0 });
    expect(w.spellcasting?.slots).toEqual({});
    expect(w.spellcasting?.cantrips).toContain("eldritch-blast");
    expect(w.lineage).toMatch(/^fiendish-legacy-/);
  });

  it("high elf wizard knows the lineage cantrip without duplicating class picks", () => {
    const e = generateCharacter(srd, { class: "wizard", species: "elf", lineage: "high-elf", background: "soldier", controller: "agent", rng: seeded(9) });
    expect(e.lineage).toBe("elven-lineage-high-elf");
    expect(e.spellcasting?.cantrips).toContain("prestidigitation");
    expect(new Set(e.spellcasting!.cantrips).size).toBe(e.spellcasting!.cantrips.length);
    expect(e.spellcasting!.cantrips).toHaveLength(4); // 3 class + 1 lineage
  });

  it("non-caster with Magic Initiate gets a spellcasting block", () => {
    const f = generateCharacter(srd, { class: "fighter", species: "orc", background: "acolyte", controller: "agent", rng: seeded(10) });
    expect(f.feats).toContain("magic-initiate");
    expect(f.spellcasting?.cantrips).toHaveLength(2);
    expect(f.spellcasting?.alwaysPrepared).toHaveLength(1);
    expect(f.spellcasting?.slots).toEqual({});
  });

  it("wishes bias obvious picks: an archer dwarf becomes a ranger with a longbow", () => {
    const a = generateCharacter(srd, { controller: "human", wishes: "I want to play a grumpy dwarf archer", rng: seeded(11) });
    expect(a.classes[0].class).toBe("ranger");
    expect(a.species).toBe("dwarf");
    expect(a.equipment.find((i) => i.srdIndex === "longbow")?.equipped).toBe(true);
    const fa = generateCharacter(srd, { class: "fighter", controller: "human", wishes: "archer", rng: seeded(12) });
    expect(fa.equipment.some((i) => i.srdIndex === "longbow")).toBe(true);
    expect(fa.feats).toContain("archery");
  });
});

describe("input resolution", () => {
  it("accepts lineage short forms, exact indexes, and display names", () => {
    const subs = (species: string) => (srd.get<any>("species", species).subspecies as { index: string }[]).map((s) => srd.get<any>("subspecies", s.index));
    const elf = subs("elf"), goliath = subs("goliath"), tiefling = subs("tiefling"), gnome = subs("gnome"), dragonborn = subs("dragonborn");
    expect(resolveLineage(elf, "wood-elf")).toBe("elven-lineage-wood-elf");
    expect(resolveLineage(elf, "High Elf")).toBe("elven-lineage-high-elf");
    expect(resolveLineage(elf, "drow")).toBe("elven-lineage-drow");
    expect(resolveLineage(elf, "Elven Lineage: Drow")).toBe("elven-lineage-drow");
    expect(resolveLineage(elf, "elven-lineage-high-elf")).toBe("elven-lineage-high-elf");
    expect(resolveLineage(goliath, "Stone Giant")).toBe("giant-ancestry-stones-endurance");
    expect(resolveLineage(goliath, "stone-giant")).toBe("giant-ancestry-stones-endurance");
    expect(resolveLineage(goliath, "cloud-giant")).toBe("giant-ancestry-clouds-jaunt");
    expect(resolveLineage(goliath, "fire-giant")).toBe("giant-ancestry-fires-burn");
    expect(resolveLineage(goliath, "frost-giant")).toBe("giant-ancestry-frosts-chill");
    expect(resolveLineage(goliath, "hill-giant")).toBe("giant-ancestry-hills-tumble");
    expect(resolveLineage(goliath, "storm-giant")).toBe("giant-ancestry-storms-thunder");
    expect(resolveLineage(goliath, "Giant Ancestry: Stone's Endurance")).toBe("giant-ancestry-stones-endurance");
    expect(resolveLineage(tiefling, "infernal")).toBe("fiendish-legacy-infernal");
    expect(resolveLineage(tiefling, "Abyssal")).toBe("fiendish-legacy-abyssal");
    expect(resolveLineage(tiefling, "chthonic")).toBe("fiendish-legacy-chthonic");
    expect(resolveLineage(gnome, "rock-gnome")).toBe("gnomish-lineage-rock-gnome");
    expect(resolveLineage(gnome, "Forest Gnome")).toBe("gnomish-lineage-forest-gnome");
    expect(resolveLineage(dragonborn, "brass")).toBe("draconic-ancestor-brass");
    expect(resolveLineage(dragonborn, "draconic-ancestor-silver")).toBe("draconic-ancestor-silver");
    expect(resolveLineage(dragonborn, "Draconic Ancestor: Gold")).toBe("draconic-ancestor-gold");
    expect(resolveLineage(dragonborn, "no-such-thing")).toBeUndefined();
  });

  it("falls back to a random lineage instead of throwing, and accepts display names for species/class/background", () => {
    const s = generateCharacter(srd, { species: "Goliath", class: "Fighter", background: "Soldier", lineage: "no-such-lineage", controller: "agent", rng: seeded(3) });
    expect(s.species).toBe("goliath");
    expect(s.classes[0].class).toBe("fighter");
    expect(s.background).toBe("soldier");
    expect(s.lineage).toMatch(/^giant-ancestry-/);
    const d = generateCharacter(srd, { species: "dragonborn", lineage: "brass", class: "paladin", controller: "agent", rng: seeded(3) });
    expect(d.lineage).toBe("draconic-ancestor-brass");
    expect(d.features.some((f) => f.name === "Breath Weapon: Fire")).toBe(true);
    const n = generateCharacter(srd, { species: "Dragonborn", lineage: undefined, class: "Wizard", controller: "agent", rng: seeded(4) });
    expect(n.lineage).toMatch(/^draconic-ancestor-/);
  });
});

describe("multi-level progression", () => {
  it("level 5 fighter has Extra Attack, 5 hit dice, 4 masteries, one ASI, and more HP", () => {
    const f = generateCharacter(srd, { class: "fighter", species: "human", level: 5, controller: "agent", rng: seeded(13) });
    expect(f.features.some((x) => x.name === "Extra Attack")).toBe(true);
    expect(f.hitDice[0].total).toBe(5);
    expect(f.classes[0].subclass).toBe("champion");
    expect(f.features.some((x) => x.source === "subclass")).toBe(true);
    expect(f.weaponMasteries).toHaveLength(4);
    expect(f.feats).toContain("ability-score-improvement");
    const conMod = Math.floor((f.abilities.con - 10) / 2);
    expect(f.hp.max).toBe(10 + 6 * 4 + conMod * 5);
  });

  it("level 20 of every class validates, with an epic boon and capped abilities", () => {
    for (const cls of CLASSES) {
      const s = generateCharacter(srd, { class: cls, level: 20, controller: "agent", rng: seeded(20) });
      expect(() => CharacterSheet.parse(s)).not.toThrow();
      expect(s.feats.some((f) => f.startsWith("boon-of-"))).toBe(true);
      expect(s.hitDice[0].total).toBe(20);
      for (const v of Object.values(s.abilities)) expect(v).toBeLessThanOrEqual(21); // 20 cap + boon's +1
      if (s.spellcasting && cls !== "warlock" && cls !== "paladin" && cls !== "ranger") {
        expect(s.spellcasting.slots["9"]?.max).toBe(1);
      }
      if (cls === "warlock") {
        expect(s.spellcasting?.pactSlots).toEqual({ level: 5, max: 4, used: 0 });
        expect(s.spellcasting?.alwaysPrepared.length).toBeGreaterThanOrEqual(4); // Mystic Arcanum
      }
      if (cls === "cleric") {
        const row = classLevelRow(srd, "cleric", 20)!;
        expect(s.spellcasting?.prepared).toHaveLength(row.spellcasting.prepared_spells);
      }
    }
  });

  it("prepared spells spread across available levels", () => {
    const c = generateCharacter(srd, { class: "cleric", level: 5, controller: "agent", rng: seeded(14) });
    const levels = new Set(c.spellcasting!.prepared.map((s) => srd.get<any>("spells", s).level));
    expect(levels).toEqual(new Set([1, 2, 3]));
    expect(c.spellcasting!.alwaysPrepared).toEqual(expect.arrayContaining(["bless", "cure-wounds"])); // Life Domain
  });
});

describe("generateParty", () => {
  it("returns 4 distinct classes covering the four roles", () => {
    const party = generateParty(srd, 4, { rng: seeded(21) });
    expect(party).toHaveLength(4);
    const classes = party.map((p) => p.classes[0].class);
    expect(new Set(classes).size).toBe(4);
    expect(["fighter", "paladin", "barbarian"]).toContain(classes[0]);
    expect(["cleric", "druid", "bard"]).toContain(classes[1]);
    expect(["rogue", "ranger", "bard", "monk"]).toContain(classes[2]);
    expect(["wizard", "sorcerer", "warlock"]).toContain(classes[3]);
    expect(new Set(party.map((p) => p.id)).size).toBe(4);
    for (const p of party) expect(p.controller).toBe("agent");
  });

  it("is deterministic for a seed", () => {
    const a = generateParty(srd, 3, { rng: seeded(42), level: 3 });
    const b = generateParty(srd, 3, { rng: seeded(42), level: 3 });
    expect(a).toEqual(b);
  });
});

describe("tables stay in sync with the SRD", () => {
  it("every loadout spell exists on that class's SRD spell list", () => {
    for (const [cls, loadout] of Object.entries(LOADOUT)) {
      const list = new Set(classSpells(srd, cls).map((s) => s.index));
      for (const c of loadout.cantrips) expect(list.has(c), `${cls} cantrip ${c}`).toBe(true);
      for (const [lv, spells] of Object.entries(loadout.spells)) {
        for (const s of spells) {
          expect(list.has(s), `${cls} level ${lv} spell ${s}`).toBe(true);
          expect(srd.get<any>("spells", s).level, `${cls} ${s} level`).toBe(Number(lv));
        }
      }
    }
    for (const t of Object.values(MAGIC_INITIATE)) for (const s of [...t.cantrips, ...t.spells]) expect(srd.get("spells", s), s).toBeTruthy();
    for (const picks of Object.values(MYSTIC_ARCANUM)) expect(picks.some((s) => srd.get("spells", s))).toBe(true);
    // Subclass spell tables may name spells outside the SRD; at least one per entry must exist.
    for (const table of Object.values(SUBCLASS_SPELLS)) for (const spells of Object.values(table)) expect(spells.some((s) => srd.get("spells", s))).toBe(true);
  });

  it("randomName produces species-flavored names", () => {
    const n = randomName(srd, "dwarf", seeded(3));
    expect(n.length).toBeGreaterThan(2);
    expect(randomName(srd, "dwarf", seeded(3))).toBe(n);
  });
});

describe("generateNpc", () => {
  it("picks an existing SRD stat block for the role", () => {
    const cases: [string, string][] = [
      ["guard captain", "guard-captain"], ["innkeeper", "commoner"], ["bandit leader", "bandit-captain"], ["cultist", "cultist"],
      ["priest", "priest"], ["scout", "scout"], ["noble", "noble"], ["hermit", "druid"], ["scholar", "commoner"], ["merchant", "commoner"],
      ["cult leader", "cultist-fanatic"], ["knight of the realm", "knight"],
    ];
    for (const [role, expected] of cases) {
      const npc = generateNpc(srd, { role, rng: seeded(5) });
      expect(npc.statBlock.index, role).toBe(expected);
      expect(srd.get("monsters", npc.statBlock.index)).toBeTruthy();
      expect(npc.statBlock.cr).toBeDefined();
    }
  });

  it("every mapped stat block exists in the SRD", () => {
    for (const [role, candidates] of Object.entries(ROLE_STATBLOCKS)) {
      expect(candidates.some((c) => srd.get("monsters", c)), role).toBe(true);
    }
  });

  it("is deterministic with a seed and honors overrides", () => {
    const a = generateNpc(srd, { role: "merchant", species: "gnome", rng: seeded(77) });
    const b = generateNpc(srd, { role: "merchant", species: "gnome", rng: seeded(77) });
    expect(a).toEqual(b);
    expect(a.species).toBe("gnome");
    const forced = generateNpc(srd, { role: "innkeeper", statBlock: "knight", name: "Old Bess", rng: seeded(1) });
    expect(forced.statBlock.index).toBe("knight");
    expect(forced.name).toBe("Old Bess");
    const md = renderNpc(forced);
    expect(md).toContain("### Old Bess");
    expect(md).toContain("`knight`");
    expect(md).toContain("Secret:");
  });
});

describe("chargenTools", () => {
  it("exposes generate_character and generate_npc, and generate_character saves to the store", async () => {
    const saved: CharacterSheet[] = [];
    const store = { saveCharacter: (s: CharacterSheet) => { saved.push(s); }, listCharacters: () => saved };
    const tools = chargenTools(srd, store, {}) as any[];
    expect(tools.map((t) => t.name)).toEqual(["generate_character", "generate_npc"]);
    const res = await tools[0].handler({ class: "bard", controller: "agent" }, {});
    expect(res.isError).toBeFalsy();
    expect(saved).toHaveLength(1);
    expect(res.content[0].text).toContain(saved[0].id);
    const npcRes = await tools[1].handler({ role: "guard", count: 2 }, {});
    expect((npcRes.content[0].text.match(/^### /gm) ?? []).length).toBe(2);
    expect(summarizeSheet(saved[0])).toContain("Bard 1");
  });
});

function isMagicInitiateCantrip(sheet: CharacterSheet, cantrip: string): boolean {
  const mi = sheet.features.find((f) => f.name === "Magic Initiate");
  if (!mi) return false;
  const name = srd.get<any>("spells", cantrip)?.name;
  return !!name && mi.description.includes(name);
}
