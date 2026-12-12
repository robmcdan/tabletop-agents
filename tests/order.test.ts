import { describe, it, expect } from "vitest";
import { beatOrder } from "../src/engine/order.js";
import { CharacterSheet } from "../src/rules/schema.js";
import { CampaignState } from "../src/campaign/types.js";

const mk = (id: string, abilities: Partial<Record<"str"|"dex"|"con"|"int"|"wis"|"cha", number>>, feats: string[] = []) =>
  CharacterSheet.parse({
    id, name: id, controller: "agent", species: "human", background: "soldier",
    classes: [{ class: "fighter", level: 1 }],
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...abilities },
    proficiencies: {}, hp: { max: 10, current: 10 }, feats,
  });
const seats = [mk("a", { cha: 8, int: 16 }), mk("b", { cha: 16, dex: 14 }), mk("c", { wis: 16 }, ["alert"])];
const state = (patch: Partial<CampaignState> = {}) => CampaignState.parse(patch);

describe("beatOrder", () => {
  it("rotates by default from the last first seat", () => {
    expect(beatOrder({ seats, situation: "default", state: state() })).toEqual(["a", "b", "c"]);
    expect(beatOrder({ seats, situation: "default", state: state({ lastFirstSeat: "a" }) })).toEqual(["b", "c", "a"]);
    expect(beatOrder({ seats, situation: "default", state: state({ lastFirstSeat: "c" }) })).toEqual(["a", "b", "c"]);
  });
  it("leads with the relevant stat and breaks ties by rotation", () => {
    expect(beatOrder({ seats, situation: "social", state: state() })[0]).toBe("b");
    expect(beatOrder({ seats, situation: "puzzle", state: state() })[0]).toBe("a");
    expect(beatOrder({ seats, situation: "exploration", state: state() })[0]).toBe("c");
    // Alert (+2 at level 1) ties b's +2 Dex; rotation order breaks the tie.
    expect(beatOrder({ seats, situation: "danger", state: state() })[0]).toBe("b");
    expect(beatOrder({ seats, situation: "danger", state: state({ lastFirstSeat: "b" }) })[0]).toBe("c");
  });
  it("uses the initiative tracker in combat and puts an addressed seat first", () => {
    const st = state({ inCombat: true, initiative: [
      { id: "goblin", name: "Goblin", initiative: 18, kind: "npc" },
      { id: "c", name: "c", initiative: 15, kind: "pc" },
      { id: "a", name: "a", initiative: 9, kind: "pc" },
    ] });
    expect(beatOrder({ seats, situation: "combat", state: st })).toEqual(["c", "a", "b"]);
    expect(beatOrder({ seats, situation: "social", state: state(), addressed: "a" })[0]).toBe("a");
  });
});
