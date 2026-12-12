import { describe, it, expect } from "vitest";
import { parseScript, resolveSpeaker } from "../src/engine/script.js";
import type { RosterEntry } from "../src/engine/types.js";

const roster: RosterEntry[] = [
  { id: "coordinator", name: "Table", role: "coordinator", controller: "agent" },
  { id: "dm", name: "Dungeon Master", role: "dm", controller: "agent" },
  { id: "bram-holloway", name: "Bram Holloway", role: "player", controller: "agent" },
  { id: "kestrel-vane", name: "Kestrel Vane", role: "player", controller: "human" },
];

describe("parseScript", () => {
  it("splits speaker lines and keeps continuation paragraphs", () => {
    const text = `**Table:** Session 1 begins.

**DM:** The salt-sheds smell of brine.

A woman in grey comes to meet you.

**Bram:** "Bram Holloway." He nods once.
(privately) **Bram Holloway:** "Keep an eye on the road."`;
    const lines = parseScript(text, roster, 1, "kestrel-vane");
    expect(lines.map((l) => [l.speaker, l.private])).toEqual([
      ["table", false], ["dm", false], ["bram-holloway", false], ["bram-holloway", true],
    ]);
    expect(lines[1].text).toContain("A woman in grey");
    expect(lines[2].speakerName).toBe("Bram Holloway");
    expect(lines[3].to).toBe("kestrel-vane");
  });

  it("treats prefix-less text as the table and splits NPC speech out of DM lines", () => {
    const text = `Spawning the party.
**DM:** Ada turns to look up the hill road.

**Ada Marsh (widow):** "Thank you for coming." She counts the coins.

Then she walks away. **Goblin Boss (monster):** "Boots off."

**Bram:** "Fine by me."`;
    const lines = parseScript(text, roster, 2, "kestrel-vane");
    expect(lines.map((l) => [l.speaker, l.speakerName, l.npc ?? false])).toEqual([
      ["table", "Table", false],
      ["dm", "DM", false],
      ["dm", "Ada Marsh", true],
      ["dm", "DM", false],
      ["dm", "Goblin Boss", true],
      ["bram-holloway", "Bram Holloway", false],
    ]);
    expect(lines[2].text).toBe(`"Thank you for coming." She counts the coins.`);
    expect(lines[2].kind).toBe("widow");
    expect(lines[3].text).toBe("Then she walks away.");
    expect(lines[4].kind).toBe("monster");
  });

  it("resolves names loosely", () => {
    expect(resolveSpeaker("bram", roster).id).toBe("bram-holloway");
    expect(resolveSpeaker("Dungeon Master", roster).id).toBe("dm");
    expect(resolveSpeaker("Kestrel", roster).id).toBe("kestrel-vane");
    expect(resolveSpeaker("Narrator", roster)).toBeNull();
  });
});

import { classifySeatReply, lineKey } from "../src/engine/script.js";
describe("classifySeatReply", () => {
  it("recognizes drafts, OOC answers, private replies and plain table lines", () => {
    expect(classifySeatReply("DRAFT: I will ask about the seal.").kind).toBe("draft");
    expect(classifySeatReply("**Draft** - hold the door").kind).toBe("draft");
    expect(classifySeatReply("(OOC) Sap lets you give disadvantage on the target's next attack.").kind).toBe("ooc");
    expect(classifySeatReply("(privately) \"Keep your voice down.\"")).toEqual({ kind: "private", text: "\"Keep your voice down.\"" });
    expect(classifySeatReply("I shake my head. \"No.\"").kind).toBe("table");
    expect(classifySeatReply("   ").kind).toBe("empty");
  });
  it("drops an old-style preamble before a separator but keeps a scene break", () => {
    const r = classifySeatReply("I updated the state. Here is the narration:\n\n---\n\nThe door opens.");
    expect(r).toEqual({ kind: "table", text: "The door opens." });
    const scene = "The road climbs for an hour and the rain stops.\n\n---\n\nAt the top, a gate.";
    expect(classifySeatReply(scene).text).toBe(scene);
  });
  it("keys lines loosely so the coordinator's copy matches the live one", () => {
    expect(lineKey("dm", "The door  opens!")).toBe(lineKey("dm", "the door opens"));
  });
});
