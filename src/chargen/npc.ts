/**
 * NPC generator: picks a fitting SRD 2024 humanoid stat block for a role and
 * dresses it with a species-flavored name, appearance, mannerism, want,
 * secret, voice, and attitude from original tables. Deterministic given rng.
 */
import type { Srd } from "../srd/index.js";
import { getRec, titleCase, type Rec } from "./srd.js";
import { NAME_TABLES, pickFrom, randomName } from "./names.js";
import { generateAppearance } from "./personality.js";

export interface Npc {
  name: string;
  species: string;
  role: string;
  statBlock: { index: string; name: string; cr?: string | number };
  appearance: string;
  mannerism: string;
  want: string;
  secret: string;
  voice: string;
  attitude: "friendly" | "neutral" | "wary" | "hostile";
}

export interface NpcOptions {
  name?: string;
  species?: string;
  /** e.g. innkeeper, guard captain, cultist, merchant, noble, priest, scout, bandit leader, hermit, scholar */
  role?: string;
  rng?: () => number;
  /** SRD monster index to force, e.g. "knight" */
  statBlock?: string;
}

/** Role keyword -> candidate SRD 2024 monster indexes (first existing wins). Longest matching key is used. */
export const ROLE_STATBLOCKS: Record<string, string[]> = {
  "guard captain": ["guard-captain", "knight", "guard"],
  "captain of the guard": ["guard-captain", "knight"],
  "watch captain": ["guard-captain", "knight"],
  "bandit leader": ["bandit-captain", "bandit"],
  "bandit captain": ["bandit-captain", "bandit"],
  "bandit chief": ["bandit-captain", "bandit"],
  "cult leader": ["cultist-fanatic", "cultist"],
  "cult fanatic": ["cultist-fanatic", "cultist"],
  "high priest": ["priest", "priest-acolyte"],
  "crime boss": ["tough-boss", "bandit-captain", "tough"],
  "gang boss": ["tough-boss", "tough"],
  "gang leader": ["tough-boss", "tough"],
  "pirate captain": ["pirate-captain", "pirate"],
  "ship captain": ["pirate-captain", "warrior-veteran", "commoner"],
  "sea captain": ["pirate-captain", "commoner"],
  "sergeant": ["warrior-veteran", "guard"],
  "veteran": ["warrior-veteran", "guard"],
  "mercenary": ["warrior-veteran", "warrior-infantry"],
  "soldier": ["warrior-infantry", "guard"],
  "infantry": ["warrior-infantry"],
  "guard": ["guard", "warrior-infantry"],
  "watchman": ["guard"],
  "constable": ["guard"],
  "sheriff": ["guard-captain", "guard"],
  "knight": ["knight", "warrior-veteran"],
  "paladin": ["knight"],
  "bandit": ["bandit"],
  "brigand": ["bandit"],
  "highwayman": ["bandit"],
  "smuggler": ["bandit", "spy"],
  "thug": ["tough", "bandit"],
  "bouncer": ["tough"],
  "enforcer": ["tough", "tough-boss"],
  "pirate": ["pirate", "bandit"],
  "sailor": ["pirate", "commoner"],
  "cultist": ["cultist"],
  "priest": ["priest", "priest-acolyte"],
  "cleric": ["priest", "priest-acolyte"],
  "acolyte": ["priest-acolyte"],
  "healer": ["priest-acolyte", "druid"],
  "monk": ["priest-acolyte", "commoner"],
  "archmage": ["archmage", "mage"],
  "mage": ["mage"],
  "wizard": ["mage"],
  "sorcerer": ["mage"],
  "warlock": ["mage", "cultist-fanatic"],
  "witch": ["mage", "druid"],
  "hedge witch": ["druid", "commoner"],
  "alchemist": ["mage", "commoner"],
  "scholar": ["commoner", "mage"],
  "sage": ["mage", "commoner"],
  "librarian": ["commoner"],
  "scribe": ["commoner"],
  "druid": ["druid"],
  "hermit": ["druid", "commoner"],
  "shaman": ["druid", "priest"],
  "noble": ["noble"],
  "lord": ["noble", "knight"],
  "lady": ["noble"],
  "baron": ["noble", "knight"],
  "duke": ["noble", "knight"],
  "mayor": ["noble", "commoner"],
  "magistrate": ["noble"],
  "courtier": ["noble", "spy"],
  "ambassador": ["noble", "spy"],
  "scout": ["scout"],
  "ranger": ["scout"],
  "hunter": ["scout"],
  "tracker": ["scout"],
  "trapper": ["scout", "commoner"],
  "guide": ["scout"],
  "spy": ["spy"],
  "informant": ["spy", "commoner"],
  "agent": ["spy"],
  "assassin": ["assassin"],
  "berserker": ["berserker"],
  "barbarian": ["berserker"],
  "gladiator": ["gladiator"],
  "champion": ["gladiator", "knight"],
  "pit fighter": ["gladiator", "tough"],
  "innkeeper": ["commoner"],
  "barkeep": ["commoner"],
  "tavern keeper": ["commoner"],
  "merchant": ["commoner", "noble"],
  "trader": ["commoner"],
  "shopkeeper": ["commoner"],
  "peddler": ["commoner"],
  "farmer": ["commoner"],
  "villager": ["commoner"],
  "peasant": ["commoner"],
  "servant": ["commoner"],
  "blacksmith": ["commoner"],
  "smith": ["commoner"],
  "miner": ["commoner"],
  "fisher": ["commoner"],
  "beggar": ["commoner"],
  "urchin": ["commoner"],
  "child": ["commoner"],
  "elder": ["commoner"],
  "minstrel": ["commoner", "spy"],
  "bard": ["commoner", "spy"],
  "entertainer": ["commoner"],
  "stable hand": ["commoner"],
  "cook": ["commoner"],
  "commoner": ["commoner"],
};

const HOSTILE_ROLES = ["bandit", "cult", "assassin", "thug", "brigand", "highwayman", "pirate", "enforcer", "boss", "fanatic"];
const WARY_ROLES = ["guard", "spy", "smuggler", "noble", "hermit", "mercenary", "scout", "watch", "sheriff", "constable", "agent", "informant"];
const FRIENDLY_ROLES = ["innkeeper", "barkeep", "tavern", "merchant", "trader", "shopkeeper", "priest", "acolyte", "healer", "farmer", "villager", "minstrel", "bard", "child", "cook", "peddler"];

export const MANNERISMS = [
  "taps a ring against the table while thinking",
  "never finishes a sentence without a proverb",
  "laughs a beat too late at every joke",
  "constantly cleans something that is already clean",
  "stands too close and speaks too quietly",
  "cracks each knuckle in order before answering a hard question",
  "refers to themself in the third person when nervous",
  "keeps glancing at the door",
  "repeats the last word you said before replying",
  "chews on a splinter of wood like it is a pipe",
  "counts on their fingers, visibly, for any sum",
  "calls everyone 'friend' and no one by name",
  "sniffs the air before entering a room",
  "straightens other people's collars without asking",
  "hums tunelessly whenever there is silence",
  "touches the doorframe on the way in and out",
  "squints as if everything is slightly too bright",
  "apologizes before and after every request",
  "speaks to animals and furniture as equals",
  "wipes their hands on their thighs after every handshake",
  "answers questions with a long pause and a short word",
  "keeps one hand inside their coat at all times",
  "draws little maps in spilled drink while talking",
  "misquotes famous people with total confidence",
  "smiles with the mouth only",
];

export const WANTS = [
  "to pay off a debt before the collectors arrive at month's end",
  "to find out who has been leaving dead crows on the doorstep",
  "to get a child into the temple school",
  "to be rid of a rival across the street, by any lawful means",
  "to see the capital once before dying",
  "to recover a stolen family heirloom",
  "to buy a plot of land outside town",
  "to be noticed by the local lord",
  "to keep the town from learning what happened at the old mill",
  "to marry someone whose family disapproves",
  "to find a cure for a sick parent",
  "to be forgiven by someone who will not speak to them",
  "to get a letter delivered to a sibling in the army",
  "to catch the thief stealing from the shrine box",
  "to be left alone, truly alone, for one whole week",
  "to prove a cowardly reputation wrong",
  "to leave this life behind and start over somewhere warm",
  "to learn to read",
  "to find the person who saved them years ago and repay them",
  "to win back a tavern lost in a wager",
  "to be the one who finally finds the missing caravan",
  "to make enough coin to retire the aging mule",
  "to see a certain cruel official humiliated in public",
  "to hold a position of real authority, however small",
  "to keep a promise made to a dying friend",
];

export const SECRETS = [
  "is skimming from the coffers they are trusted with",
  "once belonged to the cult they now claim to despise",
  "has been informing on the town to an outside power",
  "is not who they say they are; the real one died on the road",
  "hides a fugitive in the cellar",
  "owes a great deal of money to someone very dangerous",
  "killed someone in self-defense and buried the body in the orchard",
  "is secretly literate and reads other people's letters",
  "knows the location of a cache of weapons under the chapel",
  "has a child nobody in town knows about",
  "can hear a voice at night that gives them accurate predictions",
  "sells information to both sides of the local feud",
  "is slowly being blackmailed and running out of things to give",
  "witnessed the mayor's crime and has said nothing",
  "forged the deed to their own property",
  "has been poisoning a rival's well, a little at a time",
  "was a soldier on the losing side and wears someone else's name",
  "keeps a stolen magic item they cannot use and dare not sell",
  "is in love with someone they are meant to be watching",
  "has a map to something the local lord wants very badly",
  "is terminally ill and has told no one",
  "once let a prisoner go and lied about it",
  "feeds the strange creature in the woods every full moon",
  "is the one who started the rumor that ruined the old priest",
  "is far more capable in a fight than they let anyone see",
];

export const VOICES = [
  "gravelly and slow, every word weighed before it is spent",
  "bright and quick, rising at the end of each sentence",
  "flat and clipped, like reading a ledger aloud",
  "warm and booming, laughs from the belly",
  "thin and reedy, trails off mid-thought",
  "a hoarse whisper from an old throat injury",
  "melodic, with a lilting regional accent",
  "nasal and precise, fond of long words",
  "soft and soothing, the voice of someone used to calming animals",
  "sharp and sarcastic, with a short dry laugh",
  "halting, with frequent 'hm' and 'well now'",
  "deep and theatrical, every announcement a performance",
  "fast and breathless, sentences tumbling into each other",
  "slurred around the edges from drink or exhaustion",
  "oddly formal, addressing everyone as 'good sir' or 'good madam'",
  "cheerfully loud, incapable of whispering",
  "low and even, with the stillness of someone who is always listening",
  "a sing-song cadence that makes threats sound like lullabies",
];

const ROLE_GARB: Record<string, string[]> = {
  default: ["plain working clothes", "a patched travelling cloak", "clothes slightly too fine for their station", "boots that have seen a great many roads"],
  guard: ["a dented breastplate over a city tabard", "a halberd held like a walking stick", "a watch badge polished to a shine"],
  priest: ["simple robes with a worn holy symbol", "vestments a size too large", "hands stained with incense and ink"],
  noble: ["a velvet doublet and a jeweled ring on every finger", "furs out of season", "immaculate gloves that never come off"],
  merchant: ["a money belt and a quick smile", "an apron with a dozen pockets", "a ledger tucked under one arm"],
  innkeeper: ["an apron stained with the day's stew", "sleeves rolled past the elbow", "a rag over one shoulder"],
  bandit: ["mismatched leather armor", "a scarf ready to be pulled over the face", "someone else's good boots"],
  cultist: ["a hooded robe over ordinary clothes", "a tattoo peeking above the collar", "eyes that do not blink enough"],
  scout: ["leathers the color of the hills", "a strung bow and a quiet step", "a hood pulled low against the weather"],
  mage: ["robes with scorch marks at the hems", "a satchel of chalk and bone", "spectacles perched on a sharp nose"],
  scholar: ["ink-stained fingers and a cracked spine of a book", "robes smelling of dust and lamp oil", "a satchel bursting with notes"],
  hermit: ["furs and bark and a long tangle of beard", "a staff worn smooth by years of walking", "the smell of woodsmoke and herbs"],
  knight: ["mail under a surcoat with a faded crest", "a longsword with a wrapped grip", "a helm under one arm"],
  soldier: ["a company tabard and sturdy boots", "a spear kept close", "a scar that stops at the collar"],
  spy: ["forgettable clothes in forgettable colors", "nothing you would notice twice", "a coat with too many pockets"],
  assassin: ["dark, close-fitting clothes", "nothing that glints", "gloves, always gloves"],
};

export const NPC_SPECIES = Object.keys(NAME_TABLES);

function matchRole(role: string): { key: string; candidates: string[] } {
  const r = role.toLowerCase().trim();
  let best: string | undefined;
  for (const key of Object.keys(ROLE_STATBLOCKS)) {
    if (r === key || r.includes(key)) {
      if (!best || key.length > best.length) best = key;
    }
  }
  return best ? { key: best, candidates: ROLE_STATBLOCKS[best] } : { key: "commoner", candidates: ["commoner"] };
}

function garbFor(roleKey: string, role: string, rng: () => number): string {
  const r = role.toLowerCase();
  for (const key of Object.keys(ROLE_GARB)) {
    if (key !== "default" && (roleKey.includes(key) || r.includes(key))) return pickFrom(rng, ROLE_GARB[key]);
  }
  return pickFrom(rng, ROLE_GARB.default);
}

function attitudeFor(role: string, rng: () => number): Npc["attitude"] {
  const r = role.toLowerCase();
  const roll = rng();
  if (HOSTILE_ROLES.some((k) => r.includes(k))) return roll < 0.6 ? "hostile" : roll < 0.9 ? "wary" : "neutral";
  if (WARY_ROLES.some((k) => r.includes(k))) return roll < 0.5 ? "wary" : roll < 0.85 ? "neutral" : "friendly";
  if (FRIENDLY_ROLES.some((k) => r.includes(k))) return roll < 0.6 ? "friendly" : roll < 0.9 ? "neutral" : "wary";
  return roll < 0.35 ? "friendly" : roll < 0.75 ? "neutral" : roll < 0.95 ? "wary" : "hostile";
}

export function formatCr(cr: unknown): string | number | undefined {
  if (cr === undefined || cr === null) return undefined;
  const n = Number(cr);
  if (Number.isNaN(n)) return String(cr);
  if (n === 0.125) return "1/8";
  if (n === 0.25) return "1/4";
  if (n === 0.5) return "1/2";
  return n;
}

export function generateNpc(srd: Srd, opts: NpcOptions = {}): Npc {
  const rng = opts.rng ?? Math.random;
  const role = (opts.role ?? pickFrom(rng, ["innkeeper", "guard", "merchant", "priest", "scout", "noble", "farmer", "scholar", "bandit", "cultist"])).trim();
  const species = (opts.species ?? pickFrom(rng, NPC_SPECIES)).toLowerCase().trim();
  const { key, candidates } = matchRole(role);

  let blockIndex: string | undefined;
  let block: Rec | undefined;
  const forced = opts.statBlock?.toLowerCase().trim();
  if (forced) {
    block = getRec(srd, "monsters", forced);
    if (block) blockIndex = forced;
  }
  if (!blockIndex) {
    for (const c of candidates) {
      const rec = getRec(srd, "monsters", c);
      if (rec) {
        blockIndex = c;
        block = rec;
        break;
      }
    }
  }
  if (!blockIndex) {
    blockIndex = "commoner";
    block = getRec(srd, "monsters", "commoner");
  }

  const name = opts.name?.trim() || randomName(srd, species, rng);
  const appearance = generateAppearance(species, rng, `wears ${garbFor(key, role, rng)}`);
  return {
    name,
    species,
    role,
    statBlock: { index: blockIndex, name: block?.name ?? titleCase(blockIndex), cr: formatCr(block?.challenge_rating) },
    appearance,
    mannerism: pickFrom(rng, MANNERISMS),
    want: pickFrom(rng, WANTS),
    secret: pickFrom(rng, SECRETS),
    voice: pickFrom(rng, VOICES),
    attitude: attitudeFor(role, rng),
  };
}

/** Compact markdown block suitable for appending to dm/npcs.md. */
export function renderNpc(npc: Npc): string {
  const cr = npc.statBlock.cr !== undefined ? `, CR ${npc.statBlock.cr}` : "";
  return [
    `### ${npc.name} — ${titleCase(npc.species)} ${npc.role}`,
    `- Stat block: ${npc.statBlock.name} (\`${npc.statBlock.index}\`${cr})`,
    `- Attitude: ${npc.attitude}`,
    `- Appearance: ${npc.appearance}`,
    `- Mannerism: ${capitalize(npc.mannerism)}.`,
    `- Voice: ${capitalize(npc.voice)}.`,
    `- Wants: ${capitalize(npc.want)}.`,
    `- Secret: ${capitalize(npc.secret)}.`,
  ].join("\n");
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
