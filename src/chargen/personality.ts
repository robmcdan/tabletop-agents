/**
 * Original personality tables keyed by background (SRD 5.2.1 ships none),
 * short goal tables keyed by class and background, and a species-flavored
 * appearance generator. Backstory, secrets, and voice are left to the scribe.
 */
import { pickFrom } from "./names.js";

export interface PersonalityTable {
  traits: string[];
  ideals: string[];
  bonds: string[];
  flaws: string[];
}

export const PERSONALITY: Record<string, PersonalityTable> = {
  acolyte: {
    traits: [
      "I quote scripture at the worst possible moments.",
      "I bless every meal, every doorway, and every suspicious corpse.",
      "I keep a tally of good deeds and bad in a little leather book.",
      "I speak softly and wait for silence before I answer.",
      "I can recite the liturgy backward and sometimes do so when bored.",
      "I light a candle for every stranger we bury.",
      "I ask people what they believe before I ask their name.",
      "I hum hymns when I am frightened, which is often.",
      "I treat every coincidence as a sign and say so.",
    ],
    ideals: [
      "Charity: nobody who asks for bread leaves me hungry.",
      "Tradition: the old rites survived for a reason.",
      "Faith: my god will show the way if I stop talking long enough to hear it.",
      "Mercy: every soul can turn back, even the one holding the knife.",
      "Truth: a lie told in a temple echoes forever.",
      "Service: I was given hands so that I could use them for others.",
      "Order: the world is a hymn and I will not sing off-key.",
      "Zeal: doubt is a luxury for people who have never seen a miracle.",
    ],
    bonds: [
      "The priest who raised me is dying and I have not been home in years.",
      "I owe the temple a relic I lost in a card game.",
      "A child I baptized grew up to lead a cult; I mean to bring them back.",
      "My sacred text was the only thing I saved from the fire.",
      "I promised a dying stranger I would carry their last words to the capital.",
      "The temple gave me a name when I had none; I will not shame it.",
      "A heretic once saved my life, and I still do not know what to do with that.",
      "I tend a small shrine on the road; it must never go dark.",
    ],
    flaws: [
      "I trust anyone wearing holy symbols far too quickly.",
      "I cannot keep a secret told to me in confession-like confidence; I think it is guidance.",
      "I judge people by which gods they thank.",
      "I freeze when asked to hurt someone who is begging.",
      "I am certain my interpretation of the signs is the right one.",
      "I give away money the party needs.",
      "I lecture. Constantly.",
      "I have doubts I would rather die than admit aloud.",
    ],
  },
  criminal: {
    traits: [
      "I always know where the exits are and I will tell you, unasked.",
      "I never sit with my back to a door.",
      "I count coins by feel without looking down.",
      "I give everyone a nickname within an hour of meeting them.",
      "I keep my hands busy: coins, knives, string, anything.",
      "I lie about small things just to stay in practice.",
      "I am polite to guards. Extremely polite.",
      "I laugh when things go wrong; it is better than the alternative.",
      "I can fall asleep anywhere in under a minute.",
    ],
    ideals: [
      "Freedom: chains are chains, whoever forged them.",
      "Loyalty: the crew comes first, the job second, the law last.",
      "Redemption: I am trying to be the person I pretended to be.",
      "Fairness: I only rob people who can afford it.",
      "Honor among thieves: I keep my word even when nobody else does.",
      "Ambition: I will own the street I used to sleep on.",
      "Survival: I am still here, which is more than my old partners can say.",
      "Charity: half of every take goes to the people the rich forgot.",
    ],
    bonds: [
      "Someone took the fall for me and is still in a cell.",
      "I am saving to buy back the shop my family lost to a loan shark.",
      "My old fence knows where every body is buried, including the ones I buried.",
      "A guard captain has a sketch of my face and a long memory.",
      "I stole something I was supposed to deliver, and I still have it.",
      "There is a kid on the docks who thinks I am a hero. I would like to keep it that way.",
      "My crew betrayed me; I want to know who gave the order.",
      "A noble paid for my silence once. The silence is getting expensive.",
    ],
    flaws: [
      "If there is a lock, I have to open it.",
      "I pocket things without noticing I have done it.",
      "I assume everyone has a price, including my friends.",
      "I run when a fight turns bad and feel terrible about it afterward.",
      "I cannot resist a bet.",
      "I hold grudges like heirlooms.",
      "I bluff even when the truth would serve me better.",
      "Authority makes my skin itch and my mouth run.",
    ],
  },
  sage: {
    traits: [
      "I correct people's grammar, including in the middle of combat.",
      "I take notes on everything and lose the notebook weekly.",
      "I have read about this. Probably. Let me think.",
      "I answer questions with longer questions.",
      "I name my weapons after dead philosophers.",
      "I forget to eat when a puzzle is in front of me.",
      "I collect words from every language we meet.",
      "I sketch anything I cannot identify.",
      "I speak to animals and monsters as if they might answer, in case they do.",
    ],
    ideals: [
      "Knowledge: nothing should be lost twice.",
      "Curiosity: the question is always worth more than the answer.",
      "Skepticism: show me, and then show me again.",
      "Teaching: a thing known by one person is a candle; known by many it is dawn.",
      "Preservation: burn a book and you burn a thousand years.",
      "Honesty: I would rather be wrong aloud than right in secret.",
      "Humility: the more I learn, the smaller my map of certainty.",
      "Progress: the old masters were wrong about half of it, and that is wonderful.",
    ],
    bonds: [
      "My mentor vanished mid-sentence, leaving a half-finished treatise I mean to complete.",
      "The library that trained me was burned; I carry the only surviving catalogue.",
      "I am searching for a book that supposedly names the day of my death.",
      "A rival published my research under their own name.",
      "I promised a village I would find a cure for the blight killing their crops.",
      "There is a locked room in the archive that I was expelled for trying to open.",
      "My notes are the only record of a language with no living speakers.",
      "A dragon once answered my letter. I intend to meet it.",
    ],
    flaws: [
      "I am physically incapable of saying 'I don't know.'",
      "I touch things I have been told not to touch.",
      "I talk down to people who have not read what I have read.",
      "I will trade safety for a glimpse of something new.",
      "I overthink simple choices until they are no longer available.",
      "I trust written words more than living witnesses.",
      "I hoard information even from my friends, in case it is leverage later.",
      "I panic when I cannot find my notes.",
    ],
  },
  soldier: {
    traits: [
      "I wake before dawn and I do not understand people who don't.",
      "I polish my gear every night, whether it needs it or not.",
      "I speak in orders, even when asking for the salt.",
      "I know a marching song for every mood and will sing it.",
      "I size up every room for cover and chokepoints.",
      "I call everyone by their rank, whether or not they have one.",
      "I eat fast, sleep light, and never complain about either.",
      "I remember the names of everyone who ever stood in a line with me.",
      "I make dark jokes when things are grim; it keeps the hands steady.",
    ],
    ideals: [
      "Duty: somebody has to stand there, so it may as well be me.",
      "Comradeship: nobody gets left in the mud.",
      "Discipline: fear is a fact; panic is a choice.",
      "Protection: the people behind the shield wall never have to know how close it was.",
      "Honor: I fight the enemy in front of me, not the prisoner at my feet.",
      "Peace: I have seen enough war to want to end the next one before it starts.",
      "Glory: the bards will know my name, one way or another.",
      "Obedience: orders are how a hundred people act like one.",
    ],
    bonds: [
      "My unit was wiped out and I was the one sent for water.",
      "I carry a letter from a dead comrade I have not had the courage to deliver.",
      "The officer who ordered the massacre still holds a command.",
      "My old shield bears the dents of a battle nobody remembers but me.",
      "I deserted. The army believes I am dead. I would like to keep it that way.",
      "A village we burned on orders haunts me; I send them coin when I can.",
      "My sibling enlisted after me and I have not heard from them since the siege.",
      "I swore to a dying sergeant that I would see his daughter knighted.",
    ],
    flaws: [
      "I obey confident voices before I think about what they are saying.",
      "I treat every disagreement as a chain-of-command problem.",
      "Loud noises put me back on the battlefield.",
      "I drink to sleep and sleep badly anyway.",
      "I have no patience for people who have never bled for anything.",
      "I would rather charge than retreat, even when retreat is right.",
      "I assume civilians cannot take care of themselves.",
      "I will follow a terrible plan rather than let the group fall apart.",
    ],
  },
};

export const CLASS_GOALS: Record<string, string[]> = {
  barbarian: ["Earn a scar worth a song.", "Find the beast that killed my clan's elder.", "Prove the rage is a tool, not a master.", "See the sea for the first time.", "Win a drinking contest against a giant."],
  bard: ["Compose an epic the whole realm will hum.", "Play for a monarch and get paid.", "Recover a lost song said to calm dragons.", "Outwit a rival performer in public.", "Fill a tavern so full the walls creak."],
  cleric: ["Rebuild the shrine my order abandoned.", "Bring my god's light to a place that has never seen it.", "Lay a restless spirit to peace.", "Earn the right to perform the high rite.", "Heal someone the healers gave up on."],
  druid: ["Restore a grove that was logged to stumps.", "Learn the true name of the river.", "Find out what is poisoning the wild creatures nearby.", "Earn the trust of an ancient tree.", "Walk every season in a single year."],
  fighter: ["Win a tournament under my own banner.", "Master every weapon on the rack.", "Pay off the smith who made my first blade.", "Lead a company of my own someday.", "Hold a line no one else could hold."],
  monk: ["Complete the pilgrimage my master never finished.", "Perfect one technique until it is silent.", "Find the monastery's stolen relic.", "Go a year without striking in anger.", "Teach someone who thinks they cannot be taught."],
  paladin: ["Fulfil my oath in a way the order will remember.", "Hunt down the fiend that marked my family.", "Earn the trust of a town that distrusts my order.", "Be worthy of the sword I was given.", "See justice done where the law failed."],
  ranger: ["Track the thing that leaves no prints.", "Map the valley beyond the mountains.", "Settle the score with the poachers who burned the forest.", "Find my old companion animal's descendants.", "Guide a caravan through the pass without a single loss."],
  rogue: ["Pull one legendary job and retire. Allegedly.", "Find out who sold out the crew.", "Steal something from a dragon just to say I did.", "Clear my name in the city that wants me hanged.", "Build a network that owes me favors in every port."],
  sorcerer: ["Learn where my magic truly comes from.", "Control the power before it controls me.", "Find another with the same bloodline.", "Make the academy that refused me regret it.", "Cast a spell no one has ever seen."],
  warlock: ["Discover what my patron actually wants.", "Find a way out of the pact, or a way to make it mine.", "Recover the grimoire that started all this.", "Prove I am more than a borrowed power.", "Bargain with something bigger than my patron."],
  wizard: ["Fill my spellbook with a spell from every school.", "Find the lost tower of my master's master.", "Publish a treatise the colleges cannot ignore.", "Understand what was in the locked archive.", "Create a spell that bears my name."],
};

export const BACKGROUND_GOALS: Record<string, string[]> = {
  acolyte: ["Return to the temple with a story worth a sermon.", "Find out why the god has gone quiet.", "Carry the relic to its rightful altar.", "Convert one stubborn skeptic by kindness alone."],
  criminal: ["Pay off the debt that keeps me moving.", "Settle things with the old crew, one way or another.", "Buy a place where nobody knows my face.", "Figure out who has been following me since the last job."],
  sage: ["Finish the manuscript before the rival does.", "Locate the book the archive insists does not exist.", "Catalogue a creature nobody has described.", "Get the question answered that got me expelled."],
  soldier: ["Find out what became of the rest of the company.", "Deliver the letter I have carried too long.", "Make the officer answer for the order.", "Hang up the sword in a home that is mine."],
};

interface SpeciesLook {
  build: string[];
  skin: string[];
  hair: string[];
  eyes: string[];
  marks: string[];
}

export const APPEARANCE: Record<string, SpeciesLook> = {
  dragonborn: {
    build: ["broad and heavy-shouldered", "tall and rangy", "thick-necked and solid", "lean with a long stride"],
    skin: ["crimson scales", "cobalt scales", "brass scales that catch the light", "dull bronze scales", "copper scales gone green at the edges", "black scales like wet slate", "emerald scales", "gold scales", "silver scales", "white scales flecked with grey"],
    hair: ["no hair, a crest of short horns", "a frill of small spines", "a ridge of back-swept horns", "a crown of nubby horns"],
    eyes: ["gold eyes", "amber eyes with slit pupils", "pale green eyes", "red eyes"],
    marks: ["a cracked scale over the left brow", "a tail missing its tip", "old burn-scarring on one forearm", "a chipped fang", "a clan sigil scratched into a chest scale"],
  },
  dwarf: {
    build: ["stocky and barrel-chested", "short and dense as a keg", "broad with thick forearms", "compact and sure-footed"],
    skin: ["ruddy skin", "deep brown skin", "pale skin tanned at the hands and face", "weathered tan skin"],
    hair: ["an iron-grey braided beard", "red hair in thick plaits", "black hair cropped short, beard oiled", "ash-blond hair and a beard threaded with beads", "a shaved head and a magnificent moustache"],
    eyes: ["dark eyes", "grey eyes", "hazel eyes", "deep-set brown eyes"],
    marks: ["a hammer-burn on one palm", "a missing finger on the left hand", "a scar running into the beard", "a clan rune tattooed on the wrist", "a nose broken more than once"],
  },
  elf: {
    build: ["slender and long-limbed", "willowy and quick", "lean with a dancer's balance", "tall and narrow-shouldered"],
    skin: ["pale skin with a faint lustre", "warm bronze skin", "coppery skin", "obsidian-dark skin with a silver sheen", "olive skin"],
    hair: ["long silver hair", "black hair worn in a single braid", "white hair cropped to the jaw", "chestnut hair tangled with leaves", "ash-blond hair tied high"],
    eyes: ["violet eyes", "green eyes", "pale gold eyes", "grey eyes", "eyes like moonlit lavender"],
    marks: ["a thin scar across one ear", "ink-work vines down one arm", "a faint star-shaped birthmark on the cheek", "a notch in the left ear", "fingers stained with pigment"],
  },
  gnome: {
    build: ["small and wiry", "round-cheeked and quick", "slight with oversized hands", "compact and restless"],
    skin: ["tan skin", "ruddy brown skin", "pale skin freckled everywhere", "bark-brown skin"],
    hair: ["wild white hair", "a tangle of copper curls", "black hair that stands straight up", "green-tinged hair in a bun", "a tidy grey beard and bald pate"],
    eyes: ["bright blue eyes", "black button eyes", "amber eyes", "mismatched eyes"],
    marks: ["soot stains that never quite wash off", "a tiny burn-scar shaped like a gear", "spectacles perched too far down the nose", "a missing eyebrow", "pockets that visibly rattle"],
  },
  goliath: {
    build: ["towering and rangy", "massive and slab-muscled", "tall and lean as a spire", "broad as a doorway"],
    skin: ["grey skin mottled with darker patches", "slate-blue skin", "pale stone-coloured skin", "skin like weathered granite", "skin with faint lithoderm ridges"],
    hair: ["a bald, tattooed scalp", "a black topknot", "close-cropped white hair", "long dark hair braided with bone"],
    eyes: ["blue-white eyes", "dark eyes", "green eyes", "pale grey eyes"],
    marks: ["bone-growth ridges along the brow", "a tally of scars down one arm", "a chipped shoulder plate of natural stone", "frost-pale fingertips", "a clan mark painted on the cheek"],
  },
  halfling: {
    build: ["small and sturdy", "plump and nimble", "slight and quick", "short with a comfortable belly"],
    skin: ["tan skin", "ruddy skin", "brown skin", "pale freckled skin"],
    hair: ["curly brown hair", "sandy curls", "black hair tied back", "red hair in wild ringlets", "grey-streaked curls"],
    eyes: ["brown eyes", "green eyes", "hazel eyes", "dark eyes that crinkle when smiling"],
    marks: ["tufted feet, bare and leathery", "a dimple only on one side", "a scar through one eyebrow", "a pipe always within reach", "a charm bracelet of mismatched beads"],
  },
  human: {
    build: ["average height and wiry", "tall and broad", "short and stocky", "lean and sun-worn", "soft-bodied but strong", "rangy and loose-limbed"],
    skin: ["brown skin", "pale skin", "olive skin", "dark brown skin", "ruddy weather-beaten skin", "golden-tan skin"],
    hair: ["black hair cropped short", "brown hair in a loose tail", "blond hair, unevenly cut", "red hair shaved on one side", "grey-streaked dark hair", "tight black curls", "a shaved head"],
    eyes: ["brown eyes", "blue eyes", "green eyes", "grey eyes", "hazel eyes", "dark eyes"],
    marks: ["a crooked nose", "a scar across the chin", "calloused hands", "a gap-toothed grin", "faded tattoo of a ship on the forearm", "a burn on the back of one hand", "a missing earlobe"],
  },
  orc: {
    build: ["hulking and broad", "tall and heavily muscled", "thick and solid", "rangy with long arms"],
    skin: ["grey-green skin", "deep green skin", "ash-grey skin", "olive-brown skin"],
    hair: ["black hair in a long braid", "a shaved scalp with a scalp-lock", "coarse dark hair cut short", "red-brown hair matted with beads"],
    eyes: ["red eyes", "amber eyes", "yellow eyes", "dark eyes"],
    marks: ["prominent lower tusks, one chipped", "ritual scars on both cheeks", "a torn ear", "a tusk capped in iron", "old whip scars across the back"],
  },
  tiefling: {
    build: ["lithe and sharp-featured", "tall with a swaying gait", "compact and coiled", "long-limbed and graceful"],
    skin: ["red skin", "deep purple skin", "pale lavender skin", "ashen grey skin", "dark blue skin", "ochre skin"],
    hair: ["black hair falling between curved horns", "white hair swept back from ridged horns", "dark red hair and small straight horns", "no hair, polished ram's horns"],
    eyes: ["solid gold eyes", "eyes like black glass", "silver eyes with no pupil", "red eyes that catch firelight"],
    marks: ["a long tail that flicks when lying", "a broken horn-tip", "faint scales at the temples", "sharp-nailed hands", "a brand on the shoulder from a former life"],
  },
};

export function generateAppearance(species: string, rng: () => number, extra?: string): string {
  const look = APPEARANCE[species] ?? APPEARANCE.human;
  const parts = [
    `${pickFrom(rng, look.build)}, with ${pickFrom(rng, look.skin)}`,
    pickFrom(rng, look.hair),
    pickFrom(rng, look.eyes),
    `distinguishing mark: ${pickFrom(rng, look.marks)}`,
  ];
  if (extra) parts.push(extra);
  const text = parts.join("; ");
  return text[0].toUpperCase() + text.slice(1) + ".";
}

/** Pick `n` distinct entries from a table. */
export function pickDistinct<T>(rng: () => number, arr: readonly T[], n: number): T[] {
  const pool = [...arr];
  const out: T[] = [];
  while (out.length < n && pool.length) {
    const i = Math.floor(rng() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

export interface GeneratedPersonality {
  traits: string[];
  ideals: string[];
  bonds: string[];
  flaws: string[];
  goals: string[];
}

export function generatePersonality(background: string, cls: string, rng: () => number): GeneratedPersonality {
  const table = PERSONALITY[background] ?? PERSONALITY.soldier;
  return {
    traits: pickDistinct(rng, table.traits, 2),
    ideals: pickDistinct(rng, table.ideals, 1),
    bonds: pickDistinct(rng, table.bonds, 1),
    flaws: pickDistinct(rng, table.flaws, 1),
    goals: [pickFrom(rng, CLASS_GOALS[cls] ?? CLASS_GOALS.fighter), pickFrom(rng, BACKGROUND_GOALS[background] ?? BACKGROUND_GOALS.soldier)],
  };
}
