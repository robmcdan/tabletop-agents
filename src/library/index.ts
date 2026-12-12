/**
 * The quick-start library: ready-made characters (flavor written by hand,
 * mechanics generated from the `pick`) and ready-made campaigns (world, DM
 * notes, secrets, NPC roster).
 */
import { z } from "zod";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSrd, type Srd } from "../srd/index.js";
import { generateCharacter } from "../chargen/index.js";
import { CharacterSheet, Personality } from "../rules/schema.js";
type PersonalityT = z.infer<typeof Personality>;
import type { CampaignStore } from "../campaign/store.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LIBRARY_ROOT = path.resolve(HERE, "../../library");

export interface LibraryCharacter {
  id: string;
  blurb: string;
  pick: {
    name: string; species: string; lineage?: string | null; class: string; background: string;
    alignment?: string; level?: number;
  };
  personality: Partial<PersonalityT>;
}

export interface LibraryCampaign {
  slug: string;
  name: string;
  blurb: string;
  level: number;
  tone?: string;
  prompt?: string;
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await fs.readFile(file, "utf8")) as T;
}

async function exists(p: string): Promise<boolean> {
  try { await fs.access(p); return true; } catch { return false; }
}

export async function listLibraryCharacters(root = LIBRARY_ROOT): Promise<LibraryCharacter[]> {
  const dir = path.join(root, "characters");
  if (!(await exists(dir))) return [];
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  const out: LibraryCharacter[] = [];
  for (const f of files) out.push(await readJson<LibraryCharacter>(path.join(dir, f)));
  return out;
}

export async function listLibraryCampaigns(root = LIBRARY_ROOT): Promise<LibraryCampaign[]> {
  const dir = path.join(root, "campaigns");
  if (!(await exists(dir))) return [];
  const out: LibraryCampaign[] = [];
  for (const name of (await fs.readdir(dir)).sort()) {
    const meta = path.join(dir, name, "campaign.json");
    if (await exists(meta)) out.push({ ...(await readJson<LibraryCampaign>(meta)), slug: name });
  }
  return out;
}

export async function getLibraryCharacter(id: string, root = LIBRARY_ROOT): Promise<LibraryCharacter | undefined> {
  const file = path.join(root, "characters", `${id}.json`);
  return (await exists(file)) ? readJson<LibraryCharacter>(file) : undefined;
}

/** The hand-written soul file for a library character, if there is one. */
export async function readLibrarySoul(id: string, root = LIBRARY_ROOT): Promise<string> {
  const file = path.join(root, "characters", `${id}.soul.md`);
  return (await exists(file)) ? fs.readFile(file, "utf8") : "";
}

/** Generate the mechanical sheet for a library pick and lay the written personality over it. */
export function buildLibraryCharacter(
  entry: LibraryCharacter,
  opts: { controller: "agent" | "human"; level?: number; srd?: Srd; rng?: () => number; party?: CharacterSheet[] },
): CharacterSheet {
  const srd = opts.srd ?? loadSrd();
  const sheet = generateCharacter(srd, {
    name: entry.pick.name,
    species: entry.pick.species,
    lineage: entry.pick.lineage ?? undefined,
    class: entry.pick.class,
    background: entry.pick.background,
    alignment: entry.pick.alignment,
    level: opts.level ?? entry.pick.level ?? 1,
    controller: opts.controller,
    rng: opts.rng,
    party: opts.party,
  });
  const personality = Personality.parse({ ...sheet.personality, ...entry.personality });
  return CharacterSheet.parse({ ...sheet, id: entry.id, personality });
}

/** Copy a library campaign's world and DM files into a campaign directory. */
export async function applyLibraryCampaign(store: CampaignStore, slug: string, root = LIBRARY_ROOT): Promise<LibraryCampaign> {
  const dir = path.join(root, "campaigns", slug);
  const meta = await readJson<LibraryCampaign>(path.join(dir, "campaign.json"));
  const read = async (f: string) => ((await exists(path.join(dir, f))) ? fs.readFile(path.join(dir, f), "utf8") : undefined);
  await store.importCampaignContent({
    world: await read("world.md"),
    notes: await read("notes.md"),
    secrets: await read("secrets.md"),
    npcs: await read("npcs.md"),
  });
  return { ...meta, slug };
}
