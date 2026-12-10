/**
 * In-memory CampaignApi for `--mock` runs and tests. Campaigns created here
 * live only as long as the process.
 */
import type { CharacterSheet } from "../rules/schema.js";
import { mockSheets, mockCampaign } from "../engine/mock.js";
import type { CampaignApi, CampaignSummary, CreateCampaignInput, Library } from "./api.js";

export function slugify(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s || "campaign";
}

const MOCK_WORLD = `# The Thornwood Marches

A strip of farms and market towns wedged between the Greyback hills and the old Thornwood. The forest is older than the kingdom and nobody with sense logs past the first mile.

## Bramblewick

A market town of about eight hundred. Mayor **Orla Hadley** has posted a bounty of 200 gp for whoever finds out what happened to three caravans that vanished on the east road this month.

## Known places

- **The Lantern Bridge**: old stone bridge two miles east of town. Travellers hang a lantern there for luck.
- **Ashford**: a burned ranger outpost deep in the wood. Nobody goes there.
- **The Greyback hills**: goblin country, officially empty.

## Rumours

1. The goblins have a new chief who speaks Common.
2. Hadley & Sons were carrying more than wool.
3. Green lights in the forest at night.
`;

export function createMockCampaignApi(): CampaignApi {
  const first = mockCampaign("mock");
  const campaigns: CampaignSummary[] = [
    { slug: first.slug, name: first.name, mode: first.mode, createdAt: first.createdAt },
  ];
  const sheets = new Map<string, CharacterSheet[]>([["mock", mockSheets()]]);
  const worlds = new Map<string, string>([["mock", MOCK_WORLD]]);
  const library: Library = {
    campaigns: [
      { slug: "thornwood-caravans", name: "The Thornwood Caravans", blurb: "Three caravans gone missing on a forest road. A classic starter: goblins, a bridge, a secret worth more than wool.", level: 1 },
      { slug: "salt-and-stars", name: "Salt and Stars", blurb: "A port city under a dying lighthouse. Smugglers, a cult of navigators, and a sea that whispers.", level: 3 },
      { slug: "the-hollow-crown", name: "The Hollow Crown", blurb: "A succession war in a mountain kingdom; the party holds the only honest witness.", level: 5 },
    ],
    characters: [
      { id: "steve", name: "Steve", species: "halfling", class: "rogue", background: "criminal", blurb: "Dock thief with a debt and a grin." },
      { id: "mara", name: "Mara", species: "human", class: "cleric", background: "acolyte", blurb: "Life cleric who left a temple that forgot its purpose." },
      { id: "thorn", name: "Thorn", species: "elf", class: "ranger", background: "soldier", blurb: "Last survivor of the Ashford company." },
      { id: "bram", name: "Bram", species: "dwarf", class: "wizard", background: "sage", blurb: "Chalk-dusted evoker restoring a burned library." },
      { id: "ysolde", name: "Ysolde", species: "tiefling", class: "bard", background: "criminal", blurb: "Lute, knives, and a story for every door." },
    ],
  };
  return {
    async list() {
      return campaigns.map((c) => ({ ...c }));
    },
    async create(input: CreateCampaignInput) {
      let slug = slugify(input.name);
      let n = 2;
      while (campaigns.some((c) => c.slug === slug)) slug = `${slugify(input.name)}-${n++}`;
      campaigns.push({ slug, name: input.name, mode: input.mode, createdAt: new Date().toISOString() });
      const party = mockSheets().filter((s) => s.controller === "agent").slice(0, input.partySize);
      if (input.mode === "agent-dm") {
        const human = mockSheets().find((s) => s.controller === "human")!;
        const lib = input.libraryCharacter ? library.characters.find((c) => c.id === input.libraryCharacter) : undefined;
        if (lib) {
          human.name = lib.name;
          human.species = lib.species;
          human.classes[0]!.class = lib.class;
          human.background = lib.background;
        }
        if (input.humanCharacter?.name) human.name = input.humanCharacter.name;
        if (input.humanCharacter?.species) human.species = input.humanCharacter.species;
        if (input.humanCharacter?.class) human.classes[0]!.class = input.humanCharacter.class;
        if (input.humanCharacter?.background) human.background = input.humanCharacter.background;
        party.push(human);
      }
      sheets.set(slug, party);
      const libCampaign = input.libraryCampaign ? library.campaigns.find((c) => c.slug === input.libraryCampaign) : undefined;
      worlds.set(slug, libCampaign ? `# ${libCampaign.name}\n\n${libCampaign.blurb}\n` : input.prompt ? `# ${input.name}\n\n${input.prompt}\n` : "");
      return { slug };
    },
    async listCharacters(slug: string) {
      return structuredClone(sheets.get(slug) ?? []);
    },
    async library() {
      return structuredClone(library);
    },
    async readWorld(slug: string) {
      return worlds.get(slug) ?? "";
    },
  };
}
