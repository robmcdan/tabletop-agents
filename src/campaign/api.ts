/**
 * Campaign management used by the HTTP API: list, create (with a generated or
 * library party), read sheets and the world file. The worldbuilder and scribe
 * agents fill in whatever is still blank the first time the engine starts.
 */
import { listCampaigns, createCampaign, loadCampaign, slugify } from "./store.js";
import { loadSrd } from "../srd/index.js";
import { generateCharacter, generateParty } from "../chargen/index.js";
import {
  listLibraryCharacters, listLibraryCampaigns, getLibraryCharacter, buildLibraryCharacter, applyLibraryCampaign,
  readLibrarySoul,
} from "../library/index.js";
import type { CharacterSheet } from "../rules/schema.js";
import type { Mode } from "./types.js";

export interface NewCampaignInput {
  name: string;
  mode: Mode;
  /** The human's campaign idea; blank lets the worldbuilder invent one */
  prompt?: string;
  partySize?: number;
  level?: number;
  humanCharacter?: { name?: string; species?: string; class?: string; background?: string; wishes?: string };
  libraryCampaign?: string;
  libraryCharacter?: string;
  libraryParty?: boolean;
  models?: Partial<{ coordinator: string; dm: string; player: string; scribe: string }>;
}

export interface LibraryListing {
  campaigns: { slug: string; name: string; blurb: string; level: number; tone?: string }[];
  characters: { id: string; name: string; species: string; class: string; background: string; blurb: string }[];
}

export interface CampaignApi {
  list(): Promise<{ slug: string; name: string; mode: Mode; createdAt: string }[]>;
  create(input: NewCampaignInput): Promise<{ slug: string }>;
  listCharacters(slug: string): Promise<CharacterSheet[]>;
  readWorld(slug: string): Promise<string>;
  library(): Promise<LibraryListing>;
}

export function campaignApi(root?: string): CampaignApi {
  return {
    async list() {
      const all = await listCampaigns(root);
      return all.map((c) => ({ slug: c.slug, name: c.name, mode: c.mode, createdAt: c.createdAt }));
    },

    async create(input) {
      const srd = loadSrd();
      const size = Math.max(0, Math.min(5, input.partySize ?? 3));
      const level = input.level ?? 1;
      const party: CharacterSheet[] = [];
      const souls = new Map<string, string>();
      const withSoul = async (sheet: CharacterSheet, libraryId: string) => {
        const soul = await readLibrarySoul(libraryId);
        if (soul.trim()) souls.set(sheet.id, soul);
        return sheet;
      };

      if (input.libraryParty) {
        const all = await listLibraryCharacters();
        const chosen = all.find((c) => c.id === input.libraryCharacter);
        const pool = all.filter((c) => c.id !== input.libraryCharacter);
        // Prefer distinct classes so the party covers more roles.
        const seen = new Set<string>(chosen ? [chosen.pick.class] : []);
        for (const entry of pool) {
          if (party.length >= size) break;
          if (seen.has(entry.pick.class)) continue;
          seen.add(entry.pick.class);
          party.push(await withSoul(buildLibraryCharacter(entry, { controller: "agent", level, srd, party }), entry.id));
        }
      }
      if (party.length < size) {
        for (const sheet of generateParty(srd, size - party.length, { level })) party.push(sheet);
      }

      let humanCharacterId: string | undefined;
      if (input.mode === "agent-dm") {
        const lib = input.libraryCharacter ? await getLibraryCharacter(input.libraryCharacter) : undefined;
        const h = input.humanCharacter ?? {};
        const human = lib
          ? await withSoul(buildLibraryCharacter(lib, { controller: "human", level, srd, party }), lib.id)
          : generateCharacter(srd, {
              name: h.name || undefined,
              species: h.species || undefined,
              class: h.class || undefined,
              background: h.background || undefined,
              wishes: h.wishes,
              level,
              controller: "human",
              party,
            });
        humanCharacterId = human.id;
        party.push(human);
      }

      const campaign = await createCampaign({
        slug: slugify(input.name),
        name: input.name,
        mode: input.mode,
        premise: input.prompt ?? "",
        humanCharacterId,
        models: input.models,
        librarySlug: input.libraryCampaign,
      }, root);
      const store = await loadCampaign(campaign.slug, root);
      for (const sheet of party) {
        await store.saveCharacter(sheet);
        const soul = souls.get(sheet.id);
        if (soul) await store.writeSoul(sheet.id, soul);
      }
      if (input.libraryCampaign) {
        const meta = await applyLibraryCampaign(store, input.libraryCampaign);
        await store.saveCampaign({ worldReady: true, premise: input.prompt || meta.prompt || "" });
      }
      return { slug: campaign.slug };
    },

    async listCharacters(slug) {
      const store = await loadCampaign(slug, root);
      return store.listCharacters();
    },

    async readWorld(slug) {
      const store = await loadCampaign(slug, root);
      return store.readWorld();
    },

    async library() {
      const [campaigns, characters] = await Promise.all([listLibraryCampaigns(), listLibraryCharacters()]);
      return {
        campaigns: campaigns.map((c) => ({ slug: c.slug, name: c.name, blurb: c.blurb, level: c.level, tone: c.tone })),
        characters: characters.map((c) => ({
          id: c.id, name: c.pick.name, species: c.pick.species, class: c.pick.class, background: c.pick.background, blurb: c.blurb,
        })),
      };
    },
  };
}
