/**
 * Campaign management used by the HTTP API: list, create (with a generated
 * party), and read character sheets. The scribe agent adds personality and
 * backstory the first time the campaign's engine starts.
 */
import { listCampaigns, createCampaign, loadCampaign, slugify } from "./store.js";
import { loadSrd } from "../srd/index.js";
import { generateCharacter, generateParty } from "../chargen/index.js";
import type { CharacterSheet } from "../rules/schema.js";
import type { Mode } from "./types.js";

export interface NewCampaignInput {
  name: string;
  mode: Mode;
  premise?: string;
  partySize?: number;
  level?: number;
  humanCharacter?: { name?: string; species?: string; class?: string; background?: string; wishes?: string };
  models?: Partial<{ coordinator: string; dm: string; player: string; scribe: string }>;
}

export interface CampaignApi {
  list(): Promise<{ slug: string; name: string; mode: Mode; createdAt: string }[]>;
  create(input: NewCampaignInput): Promise<{ slug: string }>;
  listCharacters(slug: string): Promise<CharacterSheet[]>;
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
      const party: CharacterSheet[] = generateParty(srd, size, { level });
      let humanCharacterId: string | undefined;
      if (input.mode === "agent-dm") {
        const h = input.humanCharacter ?? {};
        const human = generateCharacter(srd, {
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
        premise: input.premise ?? "",
        humanCharacterId,
        models: input.models,
      }, root);
      const store = await loadCampaign(campaign.slug, root);
      for (const sheet of party) await store.saveCharacter(sheet);
      return { slug: campaign.slug };
    },
    async listCharacters(slug) {
      const store = await loadCampaign(slug, root);
      return store.listCharacters();
    },
  };
}
