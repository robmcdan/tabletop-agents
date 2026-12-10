import { describe, expect, it } from "vitest";
import {
  SRD_DATA_KINDS,
  getArmor,
  getBackground,
  getClass,
  getFeat,
  getSpecies,
  getSpell,
  getSubclass,
  getWeapon,
  loadSrd,
} from "../src/srd/index.js";
import { srdTools } from "../src/tools/srd.js";

const srd = loadSrd();

describe("loadSrd", () => {
  it("loads all 25 kinds with nonzero counts", () => {
    expect(SRD_DATA_KINDS).toHaveLength(25);
    for (const kind of SRD_DATA_KINDS) {
      expect(srd.list(kind).length, kind).toBeGreaterThan(0);
    }
    expect(srd.list("rules").length).toBeGreaterThan(100);
  });

  it("is memoized", () => {
    expect(loadSrd()).toBe(srd);
  });

  it("get finds by index and by case-insensitive name", () => {
    expect(srd.get("spells", "fireball")?.name).toBe("Fireball");
    expect(srd.get("spells", "Fire Bolt")?.index).toBe("fire-bolt");
    expect(srd.get("spells", "fire bolt")?.index).toBe("fire-bolt");
    expect(srd.get("spells", "nope-not-a-spell")).toBeUndefined();
  });
});

describe("search", () => {
  it("ranks Fire Bolt first for 'fire bolt'", () => {
    const hits = srd.search("fire bolt");
    expect(hits[0].kind).toBe("spells");
    expect(hits[0].name).toBe("Fire Bolt");
  });

  it("respects kind and limit", () => {
    const hits = srd.search("goblin", { kind: "monsters", limit: 3 });
    expect(hits.length).toBeLessThanOrEqual(3);
    expect(hits.every((h) => h.kind === "monsters")).toBe(true);
    expect(hits.map((h) => h.index)).toContain("goblin-warrior");
  });

  it("tolerates small typos in names", () => {
    const hits = srd.search("firebal", { kind: "spells" });
    expect(hits[0].index).toBe("fireball");
  });
});

describe("render", () => {
  it("renders a goblin stat block with AC and Actions", () => {
    const md = srd.render("monsters", "goblin-warrior")!;
    expect(md).toContain("# Goblin Warrior");
    expect(md).toMatch(/\*\*AC\*\* \d+/);
    expect(md).toContain("## Actions");
    expect(md).toContain("**CR** 1/4");
    expect(md).not.toMatch(/\/api\//);
  });

  it("renders a spell with casting details and higher-level text", () => {
    const md = srd.render("spells", "fireball")!;
    expect(md).toContain("Level 3 Evocation");
    expect(md).toContain("**Range:** 150 feet");
    expect(md).toContain("8d6");
    expect(md).toContain("Higher-Level Spell Slot");
  });

  it("renders every record of every kind without throwing or leaking URLs", () => {
    for (const kind of SRD_DATA_KINDS) {
      for (const { index } of srd.list(kind)) {
        const md = srd.render(kind, index);
        expect(md, `${kind}/${index}`).toBeTruthy();
        expect(md, `${kind}/${index}`).not.toMatch(/\/api\//);
      }
    }
  });

  it("renders a class with a level table", () => {
    const md = srd.render("classes", "fighter")!;
    expect(md).toContain("**Hit Point Die:** d10");
    expect(md).toContain("## Level Table");
    expect(md).toContain("| 3 |");
    expect(md).toContain("Fighter Subclass");
  });

  it("renders species traits with text", () => {
    const md = srd.render("species", "elf")!;
    expect(md).toContain("## Darkvision");
    expect(md).toContain("## Fey Ancestry");
    expect(md).toContain("elven-lineage-wood-elf");
  });
});

describe("rules", () => {
  it("rulesSection('grappled') returns the glossary entry first", () => {
    const sections = srd.rulesSection("grappled");
    expect(sections.length).toBeGreaterThan(0);
    expect(sections[0].title).toMatch(/^Rules Glossary > .*Grappled \[Condition\]$/);
    expect(sections[0].text).toContain("Your Speed is 0");
  });

  it("supports path queries", () => {
    const sections = srd.rulesSection("Rules Glossary > Grappled");
    expect(sections[0].title).toContain("Grappled [Condition]");
    const combat = srd.rulesSection("Playing the Game > Combat");
    expect(combat[0].title).toBe("Playing the Game > Combat");
  });

  it("finds sections by body text", () => {
    const sections = srd.rulesSection("opportunity attack");
    expect(sections.map((s) => s.title).join("\n")).toMatch(/Opportunity Attack/);
  });

  it("get/render work for the rules kind", () => {
    expect(srd.get("rules", "grappled")?.path).toContain("Grappled");
    expect(srd.render("rules", "rules-glossary/grappled")).toContain("Grappled");
  });
});

describe("class helpers", () => {
  it("classLevels returns 20 sorted rows without subclass rows", () => {
    const levels = srd.classLevels("fighter");
    expect(levels).toHaveLength(20);
    expect(levels.map((l) => l.level)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(levels.every((l) => !l.subclass)).toBe(true);
    expect(srd.subclassLevels("champion").map((l) => l.level)).toEqual([3, 7, 10, 15, 18]);
  });

  it("classSpellList lists wizard spells sorted by level", () => {
    const list = srd.classSpellList("wizard");
    expect(list.length).toBeGreaterThan(50);
    expect(list.find((s) => s.index === "fireball")?.level).toBe(3);
    for (let i = 1; i < list.length; i++) expect(list[i].level).toBeGreaterThanOrEqual(list[i - 1].level);
    expect(srd.classSpellList("fighter")).toEqual([]);
  });
});

describe("typed helpers", () => {
  it("getArmor('chain-mail') returns ac 16 heavy armor", () => {
    const a = getArmor("chain-mail")!;
    expect(a.ac).toBe(16);
    expect(a.category).toBe("heavy");
    expect(a.dexCap).toBe(0);
    expect(a.stealthDisadvantage).toBe(true);
    expect(a.strengthMin).toBe(13);
    expect(getArmor("leather-armor")!.dexCap).toBeUndefined();
    expect(getArmor("breastplate")!.dexCap).toBe(2);
    expect(getArmor("shield")!.category).toBe("shield");
    expect(getArmor("longsword")).toBeUndefined();
  });

  it("getWeapon('longsword') has mastery sap", () => {
    const w = getWeapon("longsword")!;
    expect(w.mastery).toBe("sap");
    expect(w.damage).toBe("1d8");
    expect(w.damageType).toBe("slashing");
    expect(w.versatileDamage).toBe("1d10");
    expect(w.properties).toContain("versatile");
    expect(w.category).toBe("martial");
    expect(w.type).toBe("melee");
    const bow = getWeapon("longbow")!;
    expect(bow.range).toEqual({ normal: 150, long: 600 });
    expect(bow.twoHanded).toBe(true);
    expect(getWeapon("dagger")!.range).toEqual({ normal: 20, long: 60 });
  });

  it("other getters resolve well-known indexes", () => {
    expect(getClass("fighter")?.hit_die).toBe(10);
    expect(getSubclass("champion")?.class.index).toBe("fighter");
    expect(getSpecies("elf")?.speed).toBe(30);
    expect(getBackground("soldier")?.feat.index).toBe("savage-attacker");
    expect(getFeat("alert")?.type).toBe("origin");
    expect(getSpell("fireball")?.level).toBe(3);
  });
});

describe("srdTools", () => {
  const tools = srdTools(srd);
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

  it("exposes the four tools", () => {
    expect(Object.keys(byName).sort()).toEqual(["srd_class_spells", "srd_get", "srd_rule", "srd_search"]);
  });

  it("srd_get returns a stat block and hints on miss", async () => {
    const ok = await byName.srd_get.handler({ kind: "monsters", index: "goblin-warrior" }, {});
    expect((ok.content[0] as any).text).toContain("# Goblin Warrior");
    const miss = await byName.srd_get.handler({ kind: "monsters", index: "goblin warior" }, {});
    expect((miss.content[0] as any).text).toMatch(/Did you mean/);
  });

  it("srd_rule caps output", async () => {
    const res = await byName.srd_rule.handler({ query: "combat" }, {});
    const t = (res.content[0] as any).text as string;
    expect(t.length).toBeLessThan(6500);
    expect(t).toContain("## ");
  });

  it("srd_class_spells filters by level", async () => {
    const res = await byName.srd_class_spells.handler({ class: "cleric", maxLevel: 1 }, {});
    const t = (res.content[0] as any).text as string;
    expect(t).toContain("Cantrips");
    expect(t).toContain("Level 1");
    expect(t).not.toContain("Level 2");
  });
});
