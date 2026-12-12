import { describe, expect, it } from "vitest";
import {
  buildCoordinatorPrompt,
  buildDmPrompt,
  buildPlayerPrompt,
  buildScribePrompt,
  buildWorldbuilderPrompt,
} from "../src/agents/prompts/index.js";
import { parseCharacterSheet } from "../src/rules/schema.js";
import type { Campaign } from "../src/campaign/types.js";
import type { RosterEntry } from "../src/engine/types.js";

const campaign: Campaign = {
  slug: "ember-road",
  name: "The Ember Road",
  mode: "agent-dm",
  humanCharacterId: "mara",
  premise: "A trade road through the hills has gone quiet and the caravans want to know why.",
  models: { coordinator: "opus", dm: "opus", player: "sonnet", scribe: "sonnet" },
  createdAt: "2026-01-01T00:00:00.000Z",
};

const roster: RosterEntry[] = [
  { id: "coordinator", name: "Coordinator", role: "coordinator", controller: "agent" },
  { id: "dm", name: "DM", role: "dm", controller: "agent" },
  { id: "mara", name: "Mara", role: "player", controller: "human" },
  { id: "steve", name: "Steve", role: "player", controller: "agent" },
];

const steve = parseCharacterSheet({
  id: "steve",
  name: "Steve",
  controller: "agent",
  species: "human",
  background: "soldier",
  classes: [{ class: "fighter", level: 1 }],
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 11, cha: 8 },
  proficiencies: { saves: ["str", "con"], skills: ["athletics", "intimidation"] },
  hp: { max: 12, current: 12 },
  personality: {
    traits: ["Counts exits in every room"],
    ideals: ["Orders are only as good as the person giving them"],
    bonds: ["Owes the quartermaster who got him out"],
    flaws: ["Drinks when the fighting stops"],
    secrets: ["Deserted his last post"],
    goals: ["Find work that pays"],
    voice: "Short sentences.",
  },
});

const sheetsPublic = {
  mara: "# Mara\nHuman Rogue 1",
  steve: "# Steve\nHuman Fighter 1",
};

describe("coordinator prompt", () => {
  it("covers both modes, seats, addressing, and output format", () => {
    const text = buildCoordinatorPrompt({ campaign, roster, humanSeat: "mara", sheetsPublic });
    expect(typeof text).toBe("string");
    expect(text).toContain("The Ember Road");
    expect(text).toContain("Mara");
    expect(text).toContain("Steve");
    expect(text).toContain("TURN PROTOCOL, AGENT-DM MODE");
    expect(text).toContain("TURN PROTOCOL, HUMAN-DM MODE");
    expect(text).toContain("run_in_background: false");
    expect(text).toContain("agentIds");
    expect(text).toContain("[to: table]");
    expect(text).toContain("(privately)");
    expect(text).toContain("**DM:**");
    expect(text).toContain("**Table:**");
    expect(text).toContain("write_dm_notes");
    expect(text).toContain("append_journal");
    expect(text).toContain('"steve"');
    expect(text).toContain("NEW CAMPAIGN");
    expect(text).toContain('"worldbuilder"');
    expect(text).toContain("read_world");
  });

  it("describes the human-dm seat when the human is the DM", () => {
    const text = buildCoordinatorPrompt({
      campaign: { ...campaign, mode: "human-dm", humanCharacterId: undefined },
      roster: roster.filter((r) => r.id !== "dm"),
      humanSeat: "dm",
      sheetsPublic,
    });
    expect(text).toContain("Mode: human-dm");
    expect(text).toContain("The human is the Dungeon Master");
  });
});

describe("dm prompt", () => {
  it("grounds the DM in the 2024 rules and embeds private material", () => {
    const text = buildDmPrompt({
      campaign,
      roster,
      world: "The hills are called the Ashbacks.",
      notes: "Session 1: party met at the Kettle.",
      secrets: "The caravan master is paying the bandits.",
      npcs: "Old Harl, innkeeper, Friendly.",
      sheetsPublic,
      humanCharacterId: "mara",
    });
    expect(text).toContain("Dungeon Master");
    expect(text).toContain("5 very easy, 10 easy, 15 medium, 20 hard, 25 very hard, 30 nearly impossible");
    expect(text).toContain("Heroic Inspiration");
    expect(text).toContain("roll_dice");
    expect(text).toContain("roll_initiative");
    expect(text).toContain("Disadvantage on its Initiative roll");
    expect(text).toContain("1: 50/75/100");
    expect(text).toContain("20: 6,400/13,200/22,000");
    expect(text).toContain("The caravan master is paying the bandits.");
    expect(text).toContain("Old Harl, innkeeper");
    expect(text).toContain("The hills are called the Ashbacks.");
    expect(text).toContain("The human at this table plays Mara");
    expect(text).toContain("Steve (steve)");
    expect(text).toContain("generate_npc");
    expect(text).toContain("read_world");
  });
});

describe("player prompt", () => {
  it("puts the agent in character with its sheet, journal, and party", () => {
    const text = buildPlayerPrompt({
      campaign,
      sheet: steve,
      sheetMarkdown: "# Steve\nSecrets: Deserted his last post",
      roster,
      partyPublic: sheetsPublic,
      soul: "# Test Soul\n\n## How I talk\nShort sentences.",
      journal: "Day 1. Met Mara at the Kettle.",
      humanCharacterId: "mara",
      mode: "agent-dm",
    });
    expect(text).toContain("You are a player at a 5E (2024 rules) tabletop game and you are playing Steve. Stay in character.");
    expect(text).toContain("Deserted his last post");
    expect(text).toContain("Met Mara at the Kettle");
    expect(text).toContain("Mara is played by the human");
    expect(text).toContain("roll_dice");
    expect(text).toContain("append_journal");
    expect(text).toContain("Never narrate outcomes");
    // the party section must not include Steve's own public sheet
    expect(text).not.toContain("--- Steve (steve) ---");
    expect(text).toContain("--- Mara (mara) ---");
  });

  it("treats the human as the DM in human-dm mode", () => {
    const text = buildPlayerPrompt({
      campaign: { ...campaign, mode: "human-dm", humanCharacterId: undefined },
      sheet: steve,
      sheetMarkdown: "# Steve",
      roster: roster.filter((r) => r.id !== "dm"),
      partyPublic: sheetsPublic,
      soul: "# Test Soul\n\n## How I talk\nShort sentences.",
      journal: "",
      mode: "human-dm",
    });
    expect(text).toContain("The Dungeon Master is the human at the table");
    expect(text).toContain("(no entries yet)");
  });
});

describe("scribe prompt", () => {
  it("lists every personality field and the save step", () => {
    const text = buildScribePrompt({ campaign, world: "The hills are called the Ashbacks." });
    expect(text).toContain("The Ember Road");
    expect(text).toContain("150 to 250 words");
    expect(text).toContain("update_character");
    expect(text).toContain("mysterious past");
    expect(text).toContain("The hills are called the Ashbacks.");
    for (const field of ["traits", "ideals", "bonds", "flaws", "appearance", "backstory", "secrets", "goals", "voice"]) {
      expect(text).toContain(`- ${field}:`);
    }
  });
});

describe("worldbuilder prompt", () => {
  it("asks for all four documents and respects the human's idea", () => {
    const text = buildWorldbuilderPrompt({ campaign, prompt: "A lighthouse that only lights for the dead.", party: sheetsPublic });
    expect(text).toContain("The Ember Road");
    expect(text).toContain("A lighthouse that only lights for the dead.");
    expect(text).toContain("write_world");
    expect(text).toContain('write_dm_notes kind "secrets"');
    expect(text).toContain('write_dm_notes kind "npcs"');
    expect(text).toContain("generate_npc");
    expect(text).toContain("300 to 500 words");
    expect(text).toContain("Mara");
  });

  it("invents from nothing when no idea is given", () => {
    const text = buildWorldbuilderPrompt({ campaign, party: {} });
    expect(text).toContain("The human gave no campaign idea");
    expect(text).not.toContain("THE HUMAN'S IDEA");
  });
});
