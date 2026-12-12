/**
 * Campaign file store. Implements the directory layout from docs/ARCHITECTURE.md:
 *
 *   campaigns/<slug>/
 *     campaign.json  state.json  world.md
 *     characters/<id>.json  characters/<id>.soul.md  journals/<id>.md
 *     dm/notes.md  dm/secrets.md  dm/npcs.md
 *     log/session-NN.md
 *
 * All writes are atomic (temp file + rename). Sheets and state are validated
 * with their zod schemas on every write.
 */
import { promises as fs, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { Campaign, CampaignState, type Mode } from "./types.js";
import { CharacterSheet, parseCharacterSheet } from "../rules/schema.js";
import type { LogLine } from "../engine/types.js";

export type DmNoteKind = "notes" | "secrets" | "npcs";

export interface CreateCampaignInput {
  slug?: string;
  name: string;
  mode: Mode;
  premise?: string;
  humanCharacterId?: string;
  models?: Partial<Campaign["models"]>;
  worldReady?: boolean;
  librarySlug?: string;
}

export interface CampaignContent {
  world?: string;
  notes?: string;
  secrets?: string;
  npcs?: string;
}

// ---------------------------------------------------------------------------
// Helpers

export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return s || "untitled";
}

function fileExistsSync(p: string): boolean {
  try { return statSync(p).isFile(); } catch { return false; }
}

/** Nearest ancestor of this module that contains package.json (works from src/ and dist/). */
function findRepoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (fileExistsSync(path.join(dir, "package.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

/** Default campaigns root: $DND_CAMPAIGNS_DIR or <repo>/campaigns. */
export function defaultRoot(): string {
  return process.env.DND_CAMPAIGNS_DIR || path.join(findRepoRoot(), "campaigns");
}

async function exists(p: string): Promise<boolean> {
  try { await fs.access(p); return true; } catch { return false; }
}

async function writeAtomic(file: string, data: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tmp, data, "utf8");
  await fs.rename(tmp, file);
}

async function readText(file: string, fallback = ""): Promise<string> {
  try { return await fs.readFile(file, "utf8"); } catch { return fallback; }
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await fs.readFile(file, "utf8")) as T;
}

const stringify = (v: unknown) => JSON.stringify(v, null, 2) + "\n";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** RFC 7396 JSON Merge Patch: objects merge recursively, null deletes, arrays replace wholesale. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isPlainObject(patch)) return patch;
  const out: Record<string, unknown> = isPlainObject(target) ? { ...target } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = mergePatch(out[k], v);
  }
  return out;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const sessionFile = (n: number) => `session-${pad2(n)}.md`;
const hhmm = (ts: number) => { const d = new Date(ts); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

const LOG_HEADER_RE = /^\*\*(.+?)\*\* \((\d{2}:\d{2})\): (.*)$/;
const TS_RE = / ?<!--ts:(\d+)-->$/;

/** Parse the entries of a session log file into LogLine[]. */
export function parseLog(text: string): LogLine[] {
  const out: LogLine[] = [];
  let cur: LogLine | undefined;
  for (const raw of text.split("\n")) {
    const m = LOG_HEADER_RE.exec(raw);
    if (m) {
      if (cur) out.push(finish(cur));
      let first = m[3];
      let ts = 0;
      const t = TS_RE.exec(first);
      if (t) { ts = Number(t[1]); first = first.replace(TS_RE, ""); }
      cur = { from: m[1], text: first, ts };
    } else if (cur) {
      cur.text += "\n" + raw;
    }
  }
  if (cur) out.push(finish(cur));
  return out;
  function finish(l: LogLine): LogLine { return { ...l, text: l.text.trimEnd() }; }
}

// ---------------------------------------------------------------------------
// Store

export class CampaignStore {
  readonly dir: string;
  campaign: Campaign;

  constructor(dir: string, campaign: Campaign) {
    this.dir = dir;
    this.campaign = campaign;
  }

  get slug(): string { return this.campaign.slug; }
  private file(...parts: string[]): string { return path.join(this.dir, ...parts); }

  // ---- campaign ----
  async saveCampaign(patch: Partial<Campaign>): Promise<Campaign> {
    const merged = Campaign.parse({ ...this.campaign, ...stripUndefined(patch), slug: this.campaign.slug });
    await writeAtomic(this.file("campaign.json"), stringify(merged));
    Object.assign(this.campaign, merged);
    for (const k of Object.keys(this.campaign)) if (!(k in merged)) delete (this.campaign as Record<string, unknown>)[k];
    return this.campaign;
  }

  // ---- state ----
  async getState(): Promise<CampaignState> {
    if (!(await exists(this.file("state.json")))) return CampaignState.parse({});
    return CampaignState.parse(await readJson(this.file("state.json")));
  }

  /** Shallow merge: keys set to undefined are removed. Sets updatedAt. */
  async saveState(patch: Partial<CampaignState>): Promise<CampaignState> {
    const current = await this.getState();
    const next: Record<string, unknown> = { ...current };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    next.updatedAt = new Date().toISOString();
    const state = CampaignState.parse(next);
    await writeAtomic(this.file("state.json"), stringify(state));
    return state;
  }

  // ---- characters ----
  async listCharacterIds(): Promise<string[]> {
    const dir = this.file("characters");
    if (!(await exists(dir))) return [];
    return (await fs.readdir(dir)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  }

  async listCharacters(): Promise<CharacterSheet[]> {
    const out: CharacterSheet[] = [];
    for (const id of await this.listCharacterIds()) out.push(await this.getCharacter(id));
    return out;
  }

  async hasCharacter(id: string): Promise<boolean> {
    return exists(this.file("characters", `${id}.json`));
  }

  async getCharacter(id: string): Promise<CharacterSheet> {
    const file = this.file("characters", `${id}.json`);
    if (!(await exists(file))) {
      const ids = await this.listCharacterIds();
      throw new Error(`No character "${id}" in campaign "${this.slug}". Known: ${ids.join(", ") || "none"}.`);
    }
    return parseCharacterSheet(await readJson(file));
  }

  /** Unused character id derived from a name: "mara", then "mara-2", ... */
  async newCharacterId(name: string): Promise<string> {
    const base = slugify(name);
    const taken = new Set(await this.listCharacterIds());
    if (!taken.has(base)) return base;
    for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  }

  /** Validate and write a sheet. A sheet without an id gets one from its name. */
  async saveCharacter(sheet: CharacterSheet | Record<string, unknown>): Promise<CharacterSheet> {
    const raw = { ...(sheet as Record<string, unknown>) };
    if (!raw.id || typeof raw.id !== "string") raw.id = await this.newCharacterId(String(raw.name ?? "character"));
    const parsed = parseCharacterSheet(raw);
    if (parsed.id !== slugify(parsed.id)) throw new Error(`Character id "${parsed.id}" must be a slug.`);
    await writeAtomic(this.file("characters", `${parsed.id}.json`), stringify(parsed));
    return parsed;
  }

  /** Apply an RFC 7396 merge patch (arrays replaced wholesale), validate, write. */
  async patchCharacter(id: string, patch: Record<string, unknown>): Promise<CharacterSheet> {
    const current = await this.getCharacter(id);
    const merged = mergePatch(current, patch) as Record<string, unknown>;
    merged.id = id;
    const parsed = CharacterSheet.parse(merged);
    await writeAtomic(this.file("characters", `${id}.json`), stringify(parsed));
    return parsed;
  }

  async deleteCharacter(id: string): Promise<void> {
    await fs.rm(this.file("characters", `${id}.json`), { force: true });
  }

  // ---- journals ----
  async readJournal(id: string): Promise<string> {
    return readText(this.file("journals", `${id}.md`));
  }

  /** Append a dated entry (in-game time from state when set). */
  async appendJournal(id: string, text: string): Promise<void> {
    const state = await this.getState();
    const when = state.inGameTime ? `Session ${state.sessionNumber}, ${state.inGameTime}` : `Session ${state.sessionNumber}, ${new Date().toISOString()}`;
    const file = this.file("journals", `${id}.md`);
    const existing = await readText(file);
    const head = existing ? existing.replace(/\s+$/, "") + "\n\n" : `# Journal of ${id}\n\n`;
    await writeAtomic(file, `${head}### ${when}\n\n${text.trim()}\n`);
  }

  // ---- souls (character bibles) ----
  /** characters/<id>.soul.md: who the character is and how they talk and act. */
  async readSoul(id: string): Promise<string> {
    return readText(this.file("characters", `${id}.soul.md`));
  }

  async writeSoul(id: string, text: string): Promise<void> {
    await writeAtomic(this.file("characters", `${id}.soul.md`), text.replace(/\s+$/, "") + "\n");
  }

  // ---- transcript log ----
  private async currentSessionFile(): Promise<string> {
    const state = await this.getState();
    return this.file("log", sessionFile(state.sessionNumber));
  }

  /** Last n entries of the current session transcript (all when n is omitted). */
  async readLog(n?: number): Promise<LogLine[]> {
    const entries = parseLog(await readText(await this.currentSessionFile()));
    return n === undefined ? entries : entries.slice(Math.max(0, entries.length - n));
  }

  async appendLog(line: { from: string; text: string; ts?: number }): Promise<void> {
    const ts = line.ts ?? Date.now();
    const file = await this.currentSessionFile();
    const existing = await readText(file);
    const state = await this.getState();
    const head = existing || `# Session ${state.sessionNumber}\n\n`;
    const body = line.text.replace(/\r\n/g, "\n").trim();
    const [first, ...rest] = body.split("\n");
    const entry = [`**${line.from}** (${hhmm(ts)}): ${first} <!--ts:${ts}-->`, ...rest].join("\n");
    await writeAtomic(file, `${head.replace(/\s+$/, "")}\n\n${entry}\n`);
  }

  /** Increment sessionNumber and create the next log file. */
  async startNewSession(): Promise<CampaignState> {
    const state = await this.getState();
    const next = await this.saveState({ sessionNumber: state.sessionNumber + 1, inCombat: false, initiative: [], round: 0, activeIndex: 0 });
    const file = this.file("log", sessionFile(next.sessionNumber));
    if (!(await exists(file))) await writeAtomic(file, `# Session ${next.sessionNumber}\n\nStarted ${new Date().toISOString()}\n`);
    return next;
  }

  // ---- DM notes and world ----
  async readDmNotes(kind: DmNoteKind): Promise<string> {
    return readText(this.file("dm", `${kind}.md`));
  }

  async writeDmNotes(kind: DmNoteKind, text: string, opts: { append?: boolean } = {}): Promise<void> {
    const file = this.file("dm", `${kind}.md`);
    if (opts.append) {
      const existing = await readText(file);
      await writeAtomic(file, `${existing.replace(/\s+$/, "")}\n\n${text.trim()}\n`);
    } else {
      await writeAtomic(file, text.trimEnd() + "\n");
    }
  }

  async readWorld(): Promise<string> {
    return readText(this.file("world.md"));
  }

  async writeWorld(text: string, opts: { append?: boolean } = {}): Promise<void> {
    const file = this.file("world.md");
    if (opts.append) {
      const existing = await readText(file);
      await writeAtomic(file, `${existing.replace(/\s+$/, "")}\n\n${text.trim()}\n`);
    } else {
      await writeAtomic(file, text.trimEnd() + "\n");
    }
  }

  /** Overwrite world and DM files with prepared content (quick-start library). */
  async importCampaignContent(src: CampaignContent): Promise<void> {
    if (src.world !== undefined) await this.writeWorld(src.world);
    if (src.notes !== undefined) await this.writeDmNotes("notes", src.notes);
    if (src.secrets !== undefined) await this.writeDmNotes("secrets", src.secrets);
    if (src.npcs !== undefined) await this.writeDmNotes("npcs", src.npcs);
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ---------------------------------------------------------------------------
// Module-level API

export async function listCampaigns(root = defaultRoot()): Promise<Campaign[]> {
  if (!(await exists(root))) return [];
  const out: Campaign[] = [];
  for (const name of (await fs.readdir(root)).sort()) {
    const file = path.join(root, name, "campaign.json");
    if (!(await exists(file))) continue;
    try { out.push(Campaign.parse(await readJson(file))); } catch { /* skip malformed */ }
  }
  return out;
}

export async function createCampaign(input: CreateCampaignInput, root = defaultRoot()): Promise<Campaign> {
  await fs.mkdir(root, { recursive: true });
  const base = slugify(input.slug ?? input.name);
  let slug = base;
  for (let i = 2; await exists(path.join(root, slug)); i++) slug = `${base}-${i}`;
  const dir = path.join(root, slug);
  const campaign = Campaign.parse({
    slug,
    name: input.name,
    mode: input.mode,
    premise: input.premise ?? "",
    humanCharacterId: input.humanCharacterId,
    models: { coordinator: "opus", dm: "opus", player: "sonnet", scribe: "sonnet", ...stripUndefined(input.models ?? {}) },
    worldReady: input.worldReady ?? false,
    librarySlug: input.librarySlug,
    createdAt: new Date().toISOString(),
  });
  for (const d of ["characters", "journals", "dm", "log"]) await fs.mkdir(path.join(dir, d), { recursive: true });
  await writeAtomic(path.join(dir, "campaign.json"), stringify(campaign));
  await writeAtomic(path.join(dir, "state.json"), stringify(CampaignState.parse({ sessionNumber: 1, updatedAt: campaign.createdAt })));
  await writeAtomic(path.join(dir, "world.md"), `# ${input.name}\n\n## Premise\n\n${(input.premise ?? "").trim() || "(to be written)"}\n\n## Setting\n\n## Factions\n\n## Places\n\n## Recent events\n`);
  await writeAtomic(path.join(dir, "dm", "notes.md"), `# DM notes: ${input.name}\n\n## Session prep\n\n## Running notes\n\n## Threads\n`);
  await writeAtomic(path.join(dir, "dm", "secrets.md"), `# Secrets: ${input.name}\n\n## Hidden truths\n\n## Twists\n`);
  await writeAtomic(path.join(dir, "dm", "npcs.md"), `# NPCs: ${input.name}\n\n| Name | Role | Location | Attitude | Notes |\n|---|---|---|---|---|\n`);
  await writeAtomic(path.join(dir, "log", sessionFile(1)), `# Session 1\n\nStarted ${campaign.createdAt}\n`);
  return campaign;
}

export async function loadCampaign(slug: string, root = defaultRoot()): Promise<CampaignStore> {
  const dir = path.join(root, slug);
  const file = path.join(dir, "campaign.json");
  if (!(await exists(file))) throw new Error(`No campaign "${slug}" under ${root}.`);
  const campaign = Campaign.parse(await readJson(file));
  return new CampaignStore(dir, campaign);
}

export async function importCampaignContent(slug: string, src: CampaignContent, root = defaultRoot()): Promise<void> {
  const store = await loadCampaign(slug, root);
  await store.importCampaignContent(src);
}
