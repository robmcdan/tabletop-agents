/**
 * Species-flavored name tables (original; the SRD ships none) and the
 * randomName() helper. Each species has a gender-neutral pool of 12+ given
 * names plus surnames or clan names where the species traditionally uses them.
 */
import type { Srd } from "../srd/index.js";

export interface NameTable {
  given: string[];
  /** Family / clan names; empty for species that go by one name. */
  family: string[];
  /** How given and family names join; default is a space. */
  joiner?: string;
}

export const NAME_TABLES: Record<string, NameTable> = {
  dragonborn: {
    given: ["Arjhan", "Balasar", "Kriv", "Medrash", "Nadarr", "Patrin", "Rhogar", "Torinn", "Akra", "Biri", "Harann", "Kava", "Mishann", "Nala", "Sora", "Thava", "Uadjit", "Vezera"],
    family: ["Clethtinthiallor", "Daardendrian", "Delmirev", "Drachedandion", "Kepeshkmolik", "Kerrhylon", "Kimbatuul", "Myastan", "Nemmonis", "Norixius", "Ophinshtalajiir", "Turnuroth", "Yarjerit"],
  },
  dwarf: {
    given: ["Adrik", "Baern", "Dain", "Eberk", "Flint", "Gardain", "Harbek", "Orsik", "Rurik", "Thoradin", "Vondal", "Amber", "Bardryn", "Dagnal", "Eldeth", "Gunnloda", "Helja", "Kathra", "Mardred", "Riswynn", "Torbera", "Vistra"],
    family: ["Balderk", "Battlehammer", "Brawnanvil", "Dankil", "Fireforge", "Frostbeard", "Gorunn", "Holderhek", "Ironfist", "Loderr", "Lutgehr", "Rumnaheim", "Strakeln", "Torunn", "Ungart"],
  },
  elf: {
    given: ["Adran", "Aelar", "Berrian", "Carric", "Erevan", "Galinndan", "Immeral", "Laucian", "Peren", "Riardon", "Soveliss", "Varis", "Adrie", "Birel", "Caelynn", "Drusilia", "Enna", "Felosial", "Keyleth", "Lia", "Mialee", "Naivara", "Quelenna", "Shava", "Thia", "Valanthe"],
    family: ["Amakiir", "Amastacia", "Galanodel", "Holimion", "Ilphelkiir", "Liadon", "Meliamne", "Nailo", "Siannodel", "Xiloscient", "Moonwhisper", "Starbrook"],
  },
  gnome: {
    given: ["Alston", "Boddynock", "Dimble", "Eldon", "Fonkin", "Gimble", "Glim", "Jebeddo", "Namfoodle", "Orryn", "Roondar", "Wrenn", "Zook", "Bimpnottin", "Caramip", "Donella", "Ellyjobell", "Lilli", "Nissa", "Nyx", "Oda", "Roywyn", "Tana", "Zanna"],
    family: ["Beren", "Daergel", "Folkor", "Garrick", "Nackle", "Murnig", "Ningel", "Raulnor", "Scheppen", "Timbers", "Turen", "Sparkwhistle", "Cogglewick"],
  },
  goliath: {
    given: ["Aukan", "Eglath", "Gae-Al", "Gauthak", "Ilikan", "Keothi", "Kuori", "Lo-Kag", "Manneo", "Maveith", "Nalla", "Orilo", "Paavu", "Pethani", "Thalai", "Thotham", "Uthal", "Vaunea", "Vimak"],
    family: ["Anakalathai", "Elanithino", "Gathakanathi", "Kalagiano", "Katho-Olavi", "Kolae-Gileana", "Ogolakanu", "Thuliaga", "Thunukalathi", "Vaimei-Laga"],
  },
  halfling: {
    given: ["Alton", "Ander", "Cade", "Corrin", "Eldon", "Errich", "Finnan", "Garret", "Lindal", "Merric", "Milo", "Osborn", "Perrin", "Roscoe", "Wellby", "Andry", "Bree", "Callie", "Cora", "Euphemia", "Jillian", "Kithri", "Lavinia", "Lidda", "Merla", "Nedda", "Paela", "Portia", "Seraphina", "Shaena", "Trym", "Vani", "Verna"],
    family: ["Brushgather", "Goodbarrel", "Greenbottle", "High-hill", "Hilltopple", "Leagallow", "Tealeaf", "Thorngage", "Tosscobble", "Underbough", "Puddingfoot", "Hollowbranch"],
  },
  human: {
    given: ["Ander", "Bram", "Cedric", "Darvin", "Evendur", "Geth", "Hale", "Ivor", "Jorah", "Kell", "Luthien", "Marek", "Nadia", "Oren", "Pavel", "Quinn", "Rowan", "Sera", "Tamsin", "Ulric", "Vesna", "Wren", "Yara", "Zane", "Mara", "Steve", "Elspeth", "Tobias", "Imogen", "Caspian"],
    family: ["Ashford", "Blackwood", "Carver", "Dunmore", "Evenwood", "Fairweather", "Greymantle", "Hollis", "Ironwright", "Kettleby", "Larkspur", "Marsh", "Nightingale", "Oakhurst", "Pembrook", "Redfern", "Stormwind", "Thorne", "Underhill", "Vance", "Whitlock", "Yarrow"],
  },
  orc: {
    given: ["Dench", "Feng", "Gell", "Henk", "Holg", "Imsh", "Keth", "Krusk", "Mhurren", "Ront", "Shump", "Thokk", "Baggi", "Emen", "Engong", "Kansif", "Myev", "Neega", "Ovak", "Ownka", "Shautha", "Sutha", "Vola", "Volen", "Yevelda"],
    family: ["of the Red Fang", "Bloodtusk", "Skullcleaver", "Ironhide", "Stormhowl", "Ashwalker", "Gorefist", "Thunderfoot", "Grimjaw", "Bonebreaker", "Nightgaze"],
  },
  tiefling: {
    given: ["Akmenos", "Amnon", "Barakas", "Damakos", "Ekemon", "Iados", "Kairon", "Leucis", "Melech", "Mordai", "Morthos", "Pelaios", "Skamos", "Therai", "Akta", "Anakis", "Bryseis", "Criella", "Damaia", "Ea", "Kallista", "Lerissa", "Makaria", "Nemeia", "Orianna", "Phelaia", "Rieta", "Despair", "Hope", "Reverence", "Temerity", "Torment", "Weary"],
    family: ["Ashvane", "Duskmere", "Emberlyn", "Grimsworth", "Hellbrook", "Nightbloom", "Ravenholt", "Sableheart", "Vexmoor", "Wyrmwood"],
  },
};

export function pickFrom<T>(rng: () => number, arr: readonly T[]): T {
  if (arr.length === 0) throw new Error("pickFrom: empty array");
  const i = Math.min(arr.length - 1, Math.max(0, Math.floor(rng() * arr.length)));
  return arr[i];
}

/**
 * A species-flavored full name. `srd` is accepted so callers can pass the
 * index uniformly; the tables are local because the SRD has no name lists.
 */
export function randomName(_srd: Srd | undefined, species: string, rng: () => number = Math.random): string {
  const table = NAME_TABLES[species] ?? NAME_TABLES.human;
  const given = pickFrom(rng, table.given);
  if (table.family.length === 0) return given;
  // Orcs and some others sometimes go by a single name.
  if (species === "orc" && rng() < 0.35) return given;
  const family = pickFrom(rng, table.family);
  return `${given}${table.joiner ?? " "}${family}`;
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "character";
}
