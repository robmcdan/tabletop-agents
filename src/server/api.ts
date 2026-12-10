/**
 * The campaign API the server needs. The real implementation lives in
 * src/campaign/api.ts; src/cli.ts --mock plugs in an in-memory version.
 */
import type { CharacterSheet } from "../rules/schema.js";
import type { Mode } from "../campaign/types.js";

export interface CampaignSummary {
  slug: string;
  name: string;
  mode: Mode;
  createdAt: string;
}

export interface HumanCharacterInput {
  name?: string;
  species?: string;
  class?: string;
  background?: string;
  /** Free-text wishes for the scribe: concept, tone, anything else */
  wishes?: string;
}

export interface CreateCampaignInput {
  name: string;
  mode: Mode;
  /** Free-text campaign idea; blank lets the worldbuilder invent one */
  prompt?: string;
  /** Number of agent-controlled player characters, 1-5 */
  partySize: number;
  /** Starting character level */
  level?: number;
  /** Slug of a pre-made campaign from the library */
  libraryCampaign?: string;
  /** Id of a pre-made character from the library to use as the human's own */
  libraryCharacter?: string;
  /** Fill the agent party from pre-made library characters */
  libraryParty?: boolean;
  /** Only meaningful in agent-dm mode (the human plays a character) */
  humanCharacter?: HumanCharacterInput;
  models?: {
    coordinator?: string;
    dm?: string;
    player?: string;
    scribe?: string;
  };
}

export interface LibraryCampaign {
  slug: string;
  name: string;
  blurb: string;
  level: number;
}

export interface LibraryCharacter {
  id: string;
  name: string;
  species: string;
  class: string;
  background: string;
  blurb: string;
}

export interface Library {
  campaigns: LibraryCampaign[];
  characters: LibraryCharacter[];
}

export interface CampaignApi {
  list(): Promise<CampaignSummary[]>;
  create(input: CreateCampaignInput): Promise<{ slug: string }>;
  listCharacters(slug: string): Promise<CharacterSheet[]>;
  /** Pre-made campaigns and characters for quick start */
  library(): Promise<Library>;
  /** Contents of campaigns/<slug>/world.md ("" if absent) */
  readWorld(slug: string): Promise<string>;
}
