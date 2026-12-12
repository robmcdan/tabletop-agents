import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createCampaign, importCampaignContent, listCampaigns, loadCampaign, mergePatch, parseLog, slugify, type CampaignStore,
} from "../src/campaign/store.js";
import { makeFighter, makeWizard } from "./fixtures.js";

let root: string;
let store: CampaignStore;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "dnd-store-"));
  const c = await createCampaign({ name: "The Sunken Keep", mode: "agent-dm", premise: "A keep sank into the marsh." }, root);
  store = await loadCampaign(c.slug, root);
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("slugify / mergePatch / parseLog", () => {
  it("slugifies", () => {
    expect(slugify("The Sunken Keep!")).toBe("the-sunken-keep");
    expect(slugify("Mara O'Neil")).toBe("mara-oneil");
    expect(slugify("   ")).toBe("untitled");
  });
  it("merge patch follows RFC 7396", () => {
    expect(mergePatch({ a: { b: 1, c: 2 }, d: [1, 2] }, { a: { b: null, e: 3 }, d: [9] })).toEqual({ a: { c: 2, e: 3 }, d: [9] });
    expect(mergePatch({ a: 1 }, { a: { x: 1 } })).toEqual({ a: { x: 1 } });
    expect(mergePatch({ a: 1 }, "str")).toBe("str");
  });
  it("parses multi-line log entries", () => {
    const text = "# Session 1\n\n**dm** (10:00): The door creaks. <!--ts:1000-->\nIt opens.\n\n**mara** (10:01): I step in. <!--ts:2000-->\n";
    expect(parseLog(text)).toEqual([
      { from: "dm", text: "The door creaks.\nIt opens.", ts: 1000 },
      { from: "mara", text: "I step in.", ts: 2000 },
    ]);
  });
});

describe("createCampaign / listCampaigns", () => {
  it("creates the layout with initial content", async () => {
    const dir = path.join(root, "the-sunken-keep");
    for (const f of ["campaign.json", "state.json", "world.md", "dm/notes.md", "dm/secrets.md", "dm/npcs.md", "log/session-01.md"]) {
      await expect(fs.access(path.join(dir, f))).resolves.toBeUndefined();
    }
    expect(await store.readWorld()).toContain("A keep sank into the marsh.");
    expect(await store.readDmNotes("notes")).toContain("#");
    expect(store.campaign.mode).toBe("agent-dm");
    expect(store.campaign.worldReady).toBe(false);
    expect(store.campaign.models.player).toBe("sonnet");
    const list = await listCampaigns(root);
    expect(list.map((c) => c.slug)).toEqual(["the-sunken-keep"]);
    expect((await store.getState()).sessionNumber).toBe(1);
  });
  it("dedupes slugs and accepts worldReady/librarySlug/models", async () => {
    const c2 = await createCampaign({ name: "The Sunken Keep", mode: "human-dm", worldReady: true, librarySlug: "lib-1", models: { dm: "sonnet" } }, root);
    expect(c2.slug).toBe("the-sunken-keep-2");
    expect(c2.worldReady).toBe(true);
    expect(c2.librarySlug).toBe("lib-1");
    expect(c2.models).toEqual({ coordinator: "opus", dm: "sonnet", player: "sonnet", scribe: "sonnet" });
    await expect(loadCampaign("nope", root)).rejects.toThrow(/No campaign/);
  });
  it("saveCampaign merges and validates", async () => {
    const c = await store.saveCampaign({ worldReady: true, premise: "Updated" });
    expect(c.worldReady).toBe(true);
    expect(store.campaign.premise).toBe("Updated");
    const reloaded = await loadCampaign(store.slug, root);
    expect(reloaded.campaign.worldReady).toBe(true);
    expect(reloaded.campaign.name).toBe("The Sunken Keep");
    await expect(store.saveCampaign({ mode: "bogus" as never })).rejects.toThrow();
  });
});

describe("characters", () => {
  it("saves, lists, gets, patches with validation", async () => {
    await store.saveCharacter(makeFighter());
    await store.saveCharacter(makeWizard());
    expect(await store.listCharacterIds()).toEqual(["brom", "elandra"]);
    expect((await store.getCharacter("brom")).name).toBe("Brom");
    const patched = await store.patchCharacter("brom", { coins: { gp: 25 }, equipment: [{ name: "Torch" }], personality: { secrets: null } });
    expect(patched.coins.gp).toBe(25);
    expect(patched.equipment).toEqual([{ name: "Torch", quantity: 1, equipped: false, attuned: false }]);
    expect(patched.personality.secrets).toEqual([]);
    await expect(store.patchCharacter("brom", { hp: { max: 0 } })).rejects.toThrow();
    await expect(store.getCharacter("zed")).rejects.toThrow(/No character "zed"/);
    expect((await store.getCharacter("brom")).coins.gp).toBe(25);
  });
  it("assigns deduplicated ids from names", async () => {
    const a = await store.saveCharacter({ ...makeFighter(), id: "" });
    const b = await store.saveCharacter({ ...makeFighter(), id: "" });
    expect(a.id).toBe("brom");
    expect(b.id).toBe("brom-2");
    expect(await store.newCharacterId("Brom")).toBe("brom-3");
    await expect(store.saveCharacter({ ...makeFighter(), id: "Not A Slug" })).rejects.toThrow(/slug/);
  });
  it("rejects invalid sheets", async () => {
    await expect(store.saveCharacter({ ...makeFighter(), abilities: { str: 99 } } as never)).rejects.toThrow();
  });
});

describe("journals, log, sessions", () => {
  it("appends journal entries stamped with in-game time", async () => {
    await store.saveCharacter(makeFighter());
    expect(await store.readJournal("brom")).toBe("");
    await store.appendJournal("brom", "We arrived at the keep.");
    await store.saveState({ inGameTime: "Day 2, dawn" });
    await store.appendJournal("brom", "The marsh stinks.");
    const j = await store.readJournal("brom");
    expect(j).toContain("# Journal of brom");
    expect(j).toContain("We arrived at the keep.");
    expect(j).toContain("### Session 1, Day 2, dawn");
    expect(j.indexOf("arrived")).toBeLessThan(j.indexOf("stinks"));
  });
  it("appends and reads log entries, and starts new sessions", async () => {
    await store.appendLog({ from: "dm", text: "The door creaks.\n\nIt opens.", ts: 1700000000000 });
    await store.appendLog({ from: "brom", text: "I step in.", ts: 1700000060000 });
    const raw = await fs.readFile(path.join(store.dir, "log", "session-01.md"), "utf8");
    expect(raw).toMatch(/\*\*dm\*\* \(\d\d:\d\d\): The door creaks\./);
    const all = await store.readLog();
    expect(all).toHaveLength(2);
    expect(all[0]).toEqual({ from: "dm", text: "The door creaks.\n\nIt opens.", ts: 1700000000000 });
    expect(await store.readLog(1)).toEqual([{ from: "brom", text: "I step in.", ts: 1700000060000 }]);

    const state = await store.startNewSession();
    expect(state.sessionNumber).toBe(2);
    await expect(fs.access(path.join(store.dir, "log", "session-02.md"))).resolves.toBeUndefined();
    expect(await store.readLog()).toEqual([]);
    await store.appendLog({ from: "dm", text: "Session two begins." });
    expect((await store.readLog())[0].from).toBe("dm");
  });
  it("saveState merges, removes undefined keys and stamps updatedAt", async () => {
    const s1 = await store.saveState({ scene: "Gate", coordinatorSessionId: "abc", agentIds: { dm: "a1" } });
    expect(s1.updatedAt).toBeTruthy();
    const s2 = await store.saveState({ coordinatorSessionId: undefined });
    expect(s2.scene).toBe("Gate");
    expect(s2.coordinatorSessionId).toBeUndefined();
    expect(s2.agentIds).toEqual({ dm: "a1" });
    await expect(store.saveState({ sessionNumber: 0 })).rejects.toThrow();
  });
});

describe("dm notes, world, import", () => {
  it("writes and appends dm notes and world", async () => {
    await store.writeDmNotes("secrets", "The baron is a hag.");
    expect(await store.readDmNotes("secrets")).toBe("The baron is a hag.\n");
    await store.writeDmNotes("secrets", "The hag has a sister.", { append: true });
    expect(await store.readDmNotes("secrets")).toBe("The baron is a hag.\n\nThe hag has a sister.\n");
    await store.writeWorld("# World\n\nMarsh.");
    await store.writeWorld("## Town\n\nMudford.", { append: true });
    expect(await store.readWorld()).toBe("# World\n\nMarsh.\n\n## Town\n\nMudford.\n");
  });
  it("importCampaignContent overwrites the given files only", async () => {
    await store.writeDmNotes("npcs", "keep me");
    await store.importCampaignContent({ world: "W", notes: "N" });
    expect(await store.readWorld()).toBe("W\n");
    expect(await store.readDmNotes("notes")).toBe("N\n");
    expect(await store.readDmNotes("npcs")).toBe("keep me\n");
    await importCampaignContent(store.slug, { secrets: "S" }, root);
    expect(await store.readDmNotes("secrets")).toBe("S\n");
  });
});

import { describe as describe2, it as it2, expect as expect2 } from "vitest";
import { createCampaign as cc2, loadCampaign as lc2 } from "../src/campaign/store.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe2("soul files", () => {
  it2("round-trips a soul file next to the sheet", async () => {
    const root = mkdtempSync(join(tmpdir(), "dnd-soul-"));
    const c = await cc2({ name: "Souls", mode: "human-dm" }, root);
    const store = await lc2(c.slug, root);
    expect2(await store.readSoul("nobody")).toBe("");
    await store.writeSoul("nobody", "# Nobody\n\n## Who I am\nA test.\n\n\n");
    expect2(await store.readSoul("nobody")).toBe("# Nobody\n\n## Who I am\nA test.\n");
  });
});
