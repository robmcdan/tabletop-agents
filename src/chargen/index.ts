/**
 * Character generator: builds a mechanically valid 2024 (SRD 5.2.1)
 * CharacterSheet from SRD data. Deterministic given `rng`. Personality text
 * is table-driven; backstory, secrets, and voice are left for the scribe.
 */
import type { Srd } from "../srd/index.js";
import { CharacterSheet, type AbilityName, type CharacterSheetInput, type Feature, type SkillName } from "../rules/schema.js";
import {
  armorKind, categoryMembers, classLevelRow, classLevelRows, clip, equipmentCategories, featureRecord,
  getRec, isArmor, listAll, isShield, isWeapon, resolveEquipmentOption, spellExists, titleCase, weaponMastery, weaponProps,
  type ItemDraft, type Rec,
} from "./srd.js";
import {
  abilityLabel, abilityMod, applyAsi, applyBackgroundBonus, baseAbilityScores, chooseCantrips, chooseSpells,
  hitPointsFor, keepExisting, priorityFor, profBonus, slotsFromRow, type Scores,
} from "./level.js";
import {
  BACKGROUNDS, CASTER_CLASSES, CASTING_ABILITY, CLASSES, CLASS_LANGUAGE, EPIC_BOON, FIGHTING_STYLE, FIXED_MASTERY_COUNT,
  LINEAGE_PREF, LOADOUT, MAGIC_INITIATE, MAGIC_INITIATE_LIST_PREF, MAIN_WEAPON, MASTERY_PREF, MYSTIC_ARCANUM,
  NON_EVIL_ALIGNMENTS, ORDER_CHOICE, PARTY_ROLES, SKILL_ABILITY, SKILL_PREF, SPECIES_LANGUAGE, STANDARD_LANGUAGES,
  SUBCLASS_SPELLS, VERSATILE_PREF, WISH_BACKGROUND, WISH_CLASS, WISH_LINEAGE, WISH_SPECIES, usesForIndex,
} from "./tables.js";
import { pickFrom, randomName, slugify } from "./names.js";
import { generateAppearance, generatePersonality } from "./personality.js";

export { randomName } from "./names.js";
export { baseAbilityScores, pointBuyCost } from "./level.js";
export { generateNpc, renderNpc, type Npc, type NpcOptions } from "./npc.js";

export interface GenerateOptions {
  name?: string;
  species?: string;
  lineage?: string;
  class?: string;
  subclass?: string;
  background?: string;
  /** Default 1; up to 20 by applying the 2024 level tables. */
  level?: number;
  method?: "standard" | "pointbuy" | "roll";
  alignment?: string;
  controller: "agent" | "human";
  model?: string;
  /** Seedable; default Math.random. */
  rng?: () => number;
  /** Existing party, used to diversify class/species picks when fields are omitted. */
  party?: CharacterSheet[];
  /** Free text from a human; only biases obvious picks. */
  wishes?: string;
}

const SIZES = ["tiny", "small", "medium", "large", "huge", "gargantuan"] as const;
const SPECIES = ["dragonborn", "dwarf", "elf", "gnome", "goliath", "halfling", "human", "orc", "tiefling"];
const SKIP_FEATURE_SUFFIX = ["-subclass", "-ability-score-improvement", "-epic-boon"];
const LINEAGE_CHOOSERS = new Set(["elven-lineage", "draconic-ancestry", "giant-ancestry", "fiendish-legacy", "gnomish-lineage"]);
const CATEGORY_DEFAULTS: Record<string, string> = {
  "holy-symbols": "amulet", "arcane-foci": "crystal", "druidic-foci": "sprig-of-mistletoe",
  "musical-instruments": "lute", "artisans-tools": "woodcarvers-tools", "gaming-sets": "dice",
};
const MONK_TOOLS = ["woodcarvers-tools", "cooks-utensils", "calligraphers-supplies", "painters-supplies", "flute", "drum"];
const BARD_INSTRUMENTS = ["lute", "flute", "drum", "lyre", "viol", "horn", "pan-flute"];
const GAMING_SETS = ["dice", "playing-cards", "dragonchess", "three-dragon-ante"];

interface Hints {
  class?: string;
  species?: string;
  background?: string;
  lineage?: string;
  archer: boolean;
}

function parseWishes(text: string | undefined): Hints {
  const hints: Hints = { archer: false };
  if (!text) return hints;
  for (const [re, cls] of WISH_CLASS) if (re.test(text)) { hints.class = cls; break; }
  for (const [re, sp] of WISH_SPECIES) if (re.test(text)) { hints.species = sp; break; }
  for (const [re, bg] of WISH_BACKGROUND) if (re.test(text)) { hints.background = bg; break; }
  for (const [re, ln] of WISH_LINEAGE) if (re.test(text)) { hints.lineage = ln; break; }
  hints.archer = /\b(archer|bow|arrows?|marksman|sharpshooter)\b/i.test(text);
  return hints;
}

/** Loose key: lowercase, alphanumerics only ("High Elf" / "high-elf" / "HIGH_ELF" -> "highelf"). */
function looseKey(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

/** Resolve an index-or-display-name to a real SRD index of `kind`, or undefined. */
function resolveIndex(srd: Srd, kind: "species" | "classes" | "backgrounds" | "subclasses", wanted: string | undefined): string | undefined {
  if (!wanted || !wanted.trim()) return undefined;
  const w = looseKey(wanted);
  if (!w) return undefined;
  const records = listAll(srd, kind);
  const exact = records.find((r) => looseKey(String(r.index)) === w || looseKey(String(r.name ?? "")) === w);
  if (exact) return exact.index as string;
  const partial = records.find((r) => looseKey(String(r.name ?? "")).includes(w) || looseKey(String(r.index)).includes(w));
  return partial?.index as string | undefined;
}

const LINEAGE_NOISE = /giant|ancestry|ancestor|lineage|legacy|elf|elven|gnome|gnomish|dragon|draconic|fiendish|tiefling|dwarf/g;

/**
 * Map a lineage given as an exact subspecies index ("elven-lineage-drow"),
 * a display name ("Giant Ancestry: Stone's Endurance"), or a short form
 * ("drow", "high-elf", "stone-giant", "brass", "infernal") to a subspecies
 * record of the species. Returns undefined when nothing fits.
 */
export function resolveLineage(subspecies: Rec[], wanted: string | undefined): string | undefined {
  if (!wanted || !wanted.trim()) return undefined;
  const w = looseKey(wanted);
  if (!w) return undefined;
  const entries = subspecies.map((r) => {
    const index = String(r.index);
    const name = String(r.name ?? "");
    const short = name.includes(":") ? name.slice(name.indexOf(":") + 1) : name;
    return { index, keys: [looseKey(index), looseKey(name), looseKey(short)], short: looseKey(short) };
  });
  const exact = entries.find((e) => e.keys.includes(w));
  if (exact) return exact.index;
  const core = w.replace(LINEAGE_NOISE, "");
  if (core) {
    const byCore = entries.find((e) => e.short === core) ?? entries.find((e) => e.short.startsWith(core)) ?? entries.find((e) => e.short.replace(LINEAGE_NOISE, "") === core);
    if (byCore) return byCore.index;
  }
  const contains = entries.find((e) => e.keys.some((k) => k.includes(w)) || (core.length >= 3 && e.keys.some((k) => k.includes(core))));
  return contains?.index;
}

function norm(s: string | undefined): string | undefined {
  if (!s) return undefined;
  const v = s.trim().toLowerCase().replace(/[\s_]+/g, "-");
  return v || undefined;
}

function pickDiverse<T extends string>(rng: () => number, pool: readonly T[], taken: readonly string[]): T {
  const fresh = pool.filter((p) => !taken.includes(p));
  return pickFrom(rng, fresh.length ? fresh : pool);
}

function skillFromIndex(index: string): SkillName | undefined {
  const s = index.replace(/^skill-/, "").replace(/-/g, "_");
  return s in SKILL_ABILITY ? (s as SkillName) : undefined;
}

function toolFromIndex(index: string): string {
  return index.replace(/^tool-/, "");
}

function singularWeapon(index: string): string {
  if (index.endsWith("crossbows")) return index.slice(0, -1);
  if (index.endsWith("s")) return index.slice(0, -1);
  return index;
}

function bestOf(scores: Scores, abilities: AbilityName[]): AbilityName {
  return [...abilities].sort((a, b) => scores[b] - scores[a])[0];
}

function chooseBackground(cls: string, rng: () => number): string {
  const priority = priorityFor(cls);
  const scored = BACKGROUNDS.map((bg) => {
    // Hard-coded ability lists mirror backgrounds.json (Acolyte int/wis/cha, Criminal dex/con/int, Sage con/int/wis, Soldier str/dex/con).
    const abilities: Record<string, AbilityName[]> = { acolyte: ["int", "wis", "cha"], criminal: ["dex", "con", "int"], sage: ["con", "int", "wis"], soldier: ["str", "dex", "con"] };
    const score = abilities[bg].reduce((sum, ab) => sum + (6 - priority.indexOf(ab)), 0);
    return { bg, score };
  }).sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score >= scored[0].score - 1);
  return pickFrom(rng, top).bg;
}

export function generateCharacter(srd: Srd, opts: GenerateOptions): CharacterSheet {
  const rng = opts.rng ?? Math.random;
  const level = Math.min(20, Math.max(1, Math.floor(opts.level ?? 1)));
  const party = opts.party ?? [];
  const hints = parseWishes(opts.wishes);
  const method = opts.method ?? "standard";

  // ---- Step 1: class --------------------------------------------------
  const cls = resolveIndex(srd, "classes", opts.class) ?? hints.class ?? pickDiverse(rng, CLASSES, party.map((p) => p.classes[0]?.class));
  const classRec = getRec(srd, "classes", cls);
  if (!classRec) throw new Error(`Unknown class: ${cls}`);
  const rows = classLevelRows(srd, cls);
  const row = classLevelRow(srd, cls, level) ?? rows[rows.length - 1];
  const classSpecific: Record<string, number> = {};
  for (const [k, v] of Object.entries(row?.class_specific ?? {})) if (typeof v === "number") classSpecific[k] = v;
  const die: number = classRec.hit_die ?? 8;
  const archer = hints.archer && (cls === "fighter" || cls === "ranger");

  // ---- Species / lineage ------------------------------------------------
  const species = resolveIndex(srd, "species", opts.species) ?? hints.species ?? pickDiverse(rng, SPECIES, party.map((p) => p.species));
  const speciesRec = getRec(srd, "species", species);
  if (!speciesRec) throw new Error(`Unknown species: ${species}`);
  const subspeciesIdx: string[] = (speciesRec.subspecies ?? []).map((s: Rec) => s.index);
  let lineage: string | undefined;
  if (subspeciesIdx.length) {
    const subRecs = subspeciesIdx.map((i) => getRec(srd, "subspecies", i) ?? { index: i, name: titleCase(i) });
    const matched = resolveLineage(subRecs, opts.lineage ?? undefined) ?? resolveLineage(subRecs, hints.lineage);
    const prefs = (LINEAGE_PREF[species]?.[cls] ?? LINEAGE_PREF[species]?.default ?? subspeciesIdx).filter((p) => subspeciesIdx.includes(p));
    lineage = matched ?? pickFrom(rng, prefs.length ? prefs : subspeciesIdx);
  }
  const lineageRec = lineage ? getRec(srd, "subspecies", lineage) : undefined;

  // ---- Background -------------------------------------------------------
  const background = resolveIndex(srd, "backgrounds", opts.background) ?? hints.background ?? chooseBackground(cls, rng);
  const bgRec = getRec(srd, "backgrounds", background);
  if (!bgRec) throw new Error(`Unknown background: ${background}`);

  // ---- Step 3: ability scores ------------------------------------------
  let scores = baseAbilityScores(method, cls, rng);
  const bgAbilities: AbilityName[] = (bgRec.ability_scores ?? []).map((a: Rec) => a.index as AbilityName);
  scores = applyBackgroundBonus(scores, bgAbilities, cls).scores;

  const asiNotes: { level: number; note: string }[] = [];
  const asiLevels = rows.filter((r) => r.level <= level && (r.features ?? []).some((f: Rec) => f.index === `${cls}-ability-score-improvement`)).map((r) => r.level);
  for (const lv of asiLevels) {
    const res = applyAsi(scores, cls);
    scores = res.scores;
    asiNotes.push({ level: lv, note: res.note });
  }
  const boonLevel = rows.find((r) => r.level <= level && (r.features ?? []).some((f: Rec) => f.index === `${cls}-epic-boon`))?.level;
  if (boonLevel) {
    const primary = priorityFor(cls)[0];
    scores[primary] = Math.min(30, scores[primary] + 1);
  }
  const mods = Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, abilityMod(v)])) as Record<AbilityName, number>;
  const pb = profBonus(level);

  // ---- Proficiencies ----------------------------------------------------
  const saves: AbilityName[] = (classRec.saving_throws ?? []).map((s: Rec) => s.index as AbilityName);
  const armor = new Set<string>();
  const weapons = new Set<string>();
  const tools = new Set<string>();
  const skills = new Set<SkillName>();
  const expertise = new Set<SkillName>();
  const languages = new Set<string>(["common"]);
  for (const p of classRec.proficiencies ?? []) {
    const idx: string = p.index;
    if (idx === "all-armor") ["light-armor", "medium-armor", "heavy-armor"].forEach((a) => armor.add(a));
    else if (idx.endsWith("-armor") || idx === "shields") armor.add(idx);
    else if (idx === "simple-weapons" || idx === "martial-weapons") weapons.add(idx);
    else if (idx.startsWith("saving-throw-")) continue;
    else if (["longswords", "rapiers", "scimitars", "shortswords", "whips", "hand-crossbows"].includes(idx)) weapons.add(singularWeapon(idx));
    else tools.add(toolFromIndex(idx));
  }
  // Background skills + tool.
  for (const p of bgRec.proficiencies ?? []) {
    const sk = skillFromIndex(p.index);
    if (sk) skills.add(sk);
    else tools.add(toolFromIndex(p.index));
  }
  let gamingSet: string | undefined;
  for (const choice of bgRec.proficiency_choices ?? []) {
    const options: string[] = (choice.from?.options ?? []).map((o: Rec) => o.item?.index).filter(Boolean);
    const sets = options.map(toolFromIndex).filter((o) => GAMING_SETS.includes(o));
    gamingSet = sets.length ? pickFrom(rng, sets) : options[0] ? toolFromIndex(options[0]) : undefined;
    if (gamingSet) tools.add(gamingSet);
  }
  // Class tool choices (bard instruments, monk artisan tool / instrument).
  let instrument: string | undefined;
  let monkTool: string | undefined;
  for (const choice of classRec.proficiency_choices ?? []) {
    if (choice.type !== "proficiencies") continue;
    const options: Rec[] = choice.from?.options ?? [];
    const isSkillChoice = options.some((o) => typeof o.item?.index === "string" && o.item.index.startsWith("skill-"));
    if (isSkillChoice) continue;
    if (cls === "bard") {
      const pool = options.map((o) => o.item?.index as string).filter((i) => BARD_INSTRUMENTS.includes(i));
      const picks = ["lute", ...pickDistinctFrom(rng, pool.filter((i) => i !== "lute"), choice.choose - 1)];
      picks.forEach((i) => tools.add(i));
      instrument = picks[0];
    } else if (cls === "monk") {
      monkTool = pickFrom(rng, MONK_TOOLS);
      tools.add(monkTool);
    }
  }
  // Class skill choices: prefer the class's favorites weighted by the character's best abilities.
  for (const choice of classRec.proficiency_choices ?? []) {
    const options: SkillName[] = (choice.from?.options ?? []).map((o: Rec) => skillFromIndex(o.item?.index ?? "")).filter(Boolean) as SkillName[];
    if (!options.length) continue;
    const prefs = SKILL_PREF[cls] ?? [];
    const ranked = options
      .filter((s) => !skills.has(s))
      .map((s) => ({ s, score: (prefs.includes(s) ? (12 - prefs.indexOf(s)) * 2 : 0) + mods[SKILL_ABILITY[s]] * 2 + rng() * 0.5 }))
      .sort((a, b) => b.score - a.score);
    ranked.slice(0, choice.choose).forEach((r) => skills.add(r.s));
  }

  // ---- Features ---------------------------------------------------------
  const features: Feature[] = [];
  const feats: string[] = [];
  const seen = new Set<string>();
  const usesCtx = { level, profBonus: pb, classSpecific, mods };
  const addFeature = (index: string, name: string, source: string, description: string, usesOverride?: Feature["uses"]) => {
    if (seen.has(index)) return;
    seen.add(index);
    const spec = usesOverride ?? (() => {
      const u = usesForIndex(index, usesCtx);
      return u ? { max: u.max, used: 0, recharge: u.recharge } : undefined;
    })();
    features.push({ name, source, description, ...(spec ? { uses: spec } : {}) });
  };
  const addFeat = (featIndex: string, extra?: string, source = "feat") => {
    const rec = getRec(srd, "feats", featIndex);
    if (!feats.includes(featIndex)) feats.push(featIndex);
    const desc = clip(rec?.description ?? "", 900);
    addFeature(`feat:${featIndex}`, rec?.name ?? titleCase(featIndex), source, extra ? `${extra}\n${desc}` : desc);
  };

  // Spell bookkeeping collected while walking features.
  const extraCantrips: string[] = [];
  const alwaysPrepared: string[] = [];
  const spellAbilityCandidates: AbilityName[] = [];
  let bonusCantrips = 0;
  let orderMartial = false;
  const expertiseRequests: number[] = [];
  let extraLanguages = 0;

  const martialOrder = cls === "cleric" ? scores.str >= 14 : cls === "druid" ? false : false;

  // Class features by level.
  for (const r of rows) {
    if (r.level > level) break;
    for (const f of r.features ?? []) {
      const idx: string = f.index;
      if (SKIP_FEATURE_SUFFIX.some((s) => idx.endsWith(s))) continue;
      const rec = featureRecord(srd, idx);
      let desc = clip(rec?.description ?? "", 1200);
      if (idx === "cleric-divine-order" || idx === "druid-primal-order") {
        const choice = ORDER_CHOICE[cls];
        orderMartial = martialOrder;
        const picked = orderMartial ? choice.martial : choice.caster;
        desc = `Chosen: ${picked}.\n${desc}`;
        if (orderMartial) {
          weapons.add("martial-weapons");
          armor.add(cls === "cleric" ? "heavy-armor" : "medium-armor");
        } else bonusCantrips += 1;
      }
      if (idx.endsWith("-expertise")) expertiseRequests.push(2);
      if (idx === "ranger-deft-explorer") {
        expertiseRequests.push(1);
        extraLanguages += 2;
      }
      if (idx === "rogue-thieves-cant") {
        languages.add("thieves-cant");
        extraLanguages += 1;
      }
      if (idx === "druid-druidic") languages.add("druidic");
      if (idx === "ranger-favored-enemy") alwaysPrepared.push("hunters-mark");
      if (idx === "warlock-mystic-arcanum") {
        for (const [lv, picks] of Object.entries(MYSTIC_ARCANUM)) {
          if (Number(lv) <= level) {
            const pick = picks.find((s) => spellExists(srd, s));
            if (pick) alwaysPrepared.push(pick);
          }
        }
      }
      addFeature(idx, rec?.name ?? titleCase(idx.replace(`${cls}-`, "")), "class", desc);
      if (idx.endsWith("-fighting-style")) {
        const style = (archer && FIGHTING_STYLE[`${cls}:archer`]) || FIGHTING_STYLE[cls] || "defense";
        addFeat(style, undefined, "feat");
      }
    }
  }

  // ASIs and Epic Boon.
  for (const a of asiNotes) {
    addFeature(`asi-${a.level}`, `Ability Score Improvement (level ${a.level})`, "class", `${a.note}. (Ability Score Improvement feat.)`);
    if (!feats.includes("ability-score-improvement")) feats.push("ability-score-improvement");
  }
  if (boonLevel) addFeat(EPIC_BOON[cls] ?? "boon-of-combat-prowess", `Gained at level ${boonLevel}; +1 ${abilityLabel(priorityFor(cls)[0])} applied.`);

  // Subclass at level 3+.
  let subclass: string | undefined;
  if (level >= 3) {
    const options: string[] = (classRec.subclasses ?? []).map((s: Rec) => s.index);
    const wanted = resolveIndex(srd, "subclasses", opts.subclass);
    subclass = (wanted && options.find((o) => o === wanted)) ?? options[0];
    const subRec = subclass ? getRec(srd, "subclasses", subclass) : undefined;
    for (const f of subRec?.features ?? []) {
      if ((f.level ?? 99) > level) continue;
      addFeature(`${subclass}:${f.name}`, f.name, "subclass", clip(f.description ?? "", 1200));
    }
    for (const [lv, spells] of Object.entries(SUBCLASS_SPELLS[subclass ?? ""] ?? {})) {
      if (Number(lv) <= level) alwaysPrepared.push(...spells);
    }
  }

  // Species traits.
  const speed: number = speciesRec.speed ?? 30;
  let finalSpeed = speed;
  let hpPerLevelBonus = 0;
  const traitRecs: Rec[] = [];
  for (const t of speciesRec.traits ?? []) {
    const rec = getRec(srd, "traits", t.index);
    if (rec) traitRecs.push(rec);
  }
  for (const t of lineageRec?.traits ?? []) {
    if ((t.level ?? 1) > level) continue;
    const rec = getRec(srd, "traits", t.index);
    if (rec) traitRecs.push({ ...rec, _lineage: true });
  }
  const hasDarkvision120 = traitRecs.some((t) => t.index === "darkvision-120");
  for (const t of traitRecs) {
    const idx: string = t.index;
    if (idx === "darkvision-60" && hasDarkvision120) continue;
    let desc = clip(t.description ?? "", 900);
    if (LINEAGE_CHOOSERS.has(idx) && lineageRec) desc = `Chosen: ${String(lineageRec.name).replace(/^[^:]+:\s*/, "")}.\n${clip(t.description ?? "", 500)}`;
    if (typeof t.speed === "number") finalSpeed = Math.max(finalSpeed, t.speed);
    if (idx === "dwarven-toughness") hpPerLevelBonus = 1;
    for (const s of t.spells ?? []) {
      const sp = s.spell?.index;
      if (!sp) continue;
      const rec = getRec(srd, "spells", sp);
      if (rec?.level === 0) extraCantrips.push(sp);
      else alwaysPrepared.push(sp);
      spellAbilityCandidates.push("int", "wis", "cha");
    }
    if (idx === "gnomish-lineage-forest-gnome") alwaysPrepared.push("speak-with-animals");
    if (idx === "gnomish-lineage-rock-gnome") extraCantrips.push("mending", "prestidigitation");
    if (idx === "gnomish-lineage-forest-gnome") extraCantrips.push("minor-illusion");
    if (t.proficiency_choices) {
      const options = (t.proficiency_choices.from?.options ?? []).map((o: Rec) => skillFromIndex(o.item?.index ?? "")).filter(Boolean) as SkillName[];
      const prefs = SKILL_PREF[cls] ?? [];
      const pick = [...options].filter((s) => !skills.has(s)).sort((a, b) => (prefs.indexOf(a) === -1 ? 99 : prefs.indexOf(a)) - (prefs.indexOf(b) === -1 ? 99 : prefs.indexOf(b)))[0];
      if (pick) {
        skills.add(pick);
        desc = `Chosen: ${titleCase(pick.replace(/_/g, "-"))}.\n${desc}`;
      }
    }
    addFeature(idx, t.name ?? titleCase(idx), "species", desc);
  }

  // Origin feat(s) from background, plus Versatile for humans.
  const originFeats: { feat: string; list?: "cleric" | "druid" | "wizard" }[] = [];
  const bgFeat: string | undefined = bgRec.feat?.index;
  if (bgFeat) originFeats.push({ feat: bgFeat, list: bgFeat === "magic-initiate" ? ((String(bgRec.feat?.note ?? "wizard").toLowerCase()) as "cleric" | "druid" | "wizard") : undefined });
  if (traitRecs.some((t) => t.index === "versatile")) {
    const prefs = VERSATILE_PREF[cls] ?? ["alert", "skilled", "savage-attacker"];
    const pick = prefs.find((p) => p !== bgFeat || p === "magic-initiate") ?? "alert";
    if (pick === "magic-initiate") {
      const usedList = originFeats.find((f) => f.feat === "magic-initiate")?.list;
      const list = (MAGIC_INITIATE_LIST_PREF[cls] ?? ["wizard", "cleric", "druid"]).find((l) => l !== usedList) ?? "druid";
      originFeats.push({ feat: pick, list });
    } else originFeats.push({ feat: pick });
  }
  const knownSpells = new Set<string>(extraCantrips);
  for (const of of originFeats) {
    if (of.feat === "magic-initiate" && of.list) {
      const table = MAGIC_INITIATE[of.list];
      const classCantrips = new Set(CASTER_CLASSES.has(cls) ? (LOADOUT[cls]?.cantrips ?? []).slice(0, 3) : []);
      const cantrips = table.cantrips.filter((c) => spellExists(srd, c) && !knownSpells.has(c) && !classCantrips.has(c)).slice(0, 2);
      const spell = table.spells.find((s) => spellExists(srd, s) && !alwaysPrepared.includes(s)) ?? table.spells[0];
      cantrips.forEach((c) => { extraCantrips.push(c); knownSpells.add(c); });
      alwaysPrepared.push(spell);
      spellAbilityCandidates.push("int", "wis", "cha");
      const names = (idx: string) => getRec(srd, "spells", idx)?.name ?? titleCase(idx);
      addFeat("magic-initiate", `Spell list: ${titleCase(of.list)}. Cantrips: ${cantrips.map(names).join(", ")}. Level 1 spell: ${names(spell)} (always prepared; one free cast per Long Rest).`);
      const f = features.find((x) => x.name === "Magic Initiate");
      if (f) f.uses = { max: 1, used: 0, recharge: "long_rest" };
    } else if (of.feat === "skilled") {
      const prefs = [...(SKILL_PREF[cls] ?? []), ...(Object.keys(SKILL_ABILITY) as SkillName[])];
      const picks: SkillName[] = [];
      for (const s of prefs) if (!skills.has(s) && !picks.includes(s) && picks.length < 3) picks.push(s);
      picks.forEach((s) => skills.add(s));
      addFeat("skilled", `Chosen: ${picks.map((p) => titleCase(p.replace(/_/g, "-"))).join(", ")}.`);
    } else addFeat(of.feat);
  }

  // Expertise picks (Rogue 1/6, Bard 2/9, Ranger 2 (Deft Explorer)/9).
  for (const n of expertiseRequests) {
    const prefs = [...(SKILL_PREF[cls] ?? []), ...skills];
    let added = 0;
    for (const s of prefs) {
      if (added >= n) break;
      if (skills.has(s) && !expertise.has(s)) { expertise.add(s); added++; }
    }
  }

  // Languages: Common + two standard, flavored by species and class, plus class extras.
  const langPrefs = [...(SPECIES_LANGUAGE[species] ?? []), CLASS_LANGUAGE[cls], ...STANDARD_LANGUAGES];
  let need = 2 + extraLanguages;
  for (const l of langPrefs) {
    if (need <= 0) break;
    if (l && !languages.has(l)) { languages.add(l); need--; }
  }

  // ---- Equipment --------------------------------------------------------
  const chooseFromCategory = (cat: string): string | undefined => {
    if (cat === "musical-instruments") return instrument ?? (monkTool && BARD_INSTRUMENTS.includes(monkTool) ? monkTool : CATEGORY_DEFAULTS[cat]);
    if (cat === "artisans-tools") return monkTool && !BARD_INSTRUMENTS.includes(monkTool) ? monkTool : CATEGORY_DEFAULTS[cat];
    if (cat === "gaming-sets") return gamingSet ?? CATEGORY_DEFAULTS[cat];
    return CATEGORY_DEFAULTS[cat] ?? categoryMembers(srd, cat)[0];
  };
  const items: ItemDraft[] = [];
  let gp = 0;
  const merge = (drafts: ItemDraft[]) => {
    for (const d of drafts) {
      const existing = items.find((i) => i.srdIndex && i.srdIndex === d.srdIndex && i.notes === d.notes);
      if (existing) existing.quantity += d.quantity;
      else items.push({ ...d });
    }
  };
  const classOptions: Rec[] = classRec.starting_equipment_options?.[0]?.from?.options ?? [];
  const optionIndex = archer && cls === "fighter" && classOptions.length > 1 ? 1 : 0;
  const classOption = classOptions[optionIndex] ?? classOptions[0];
  if (classOption) {
    const r = resolveEquipmentOption(srd, classOption, chooseFromCategory);
    merge(r.items);
    gp += r.gp;
  }
  if (cls === "bard" && instrument && !items.some((i) => i.srdIndex === instrument)) {
    const rec = getRec(srd, "equipment", instrument);
    merge([{ name: rec?.name ?? titleCase(instrument), srdIndex: instrument, quantity: 1, equipped: false, attuned: false }]);
  }
  const bgOption: Rec | undefined = bgRec.equipment_options?.[0]?.from?.options?.[0];
  if (bgOption) {
    const r = resolveEquipmentOption(srd, bgOption, chooseFromCategory);
    merge(r.items);
    gp += r.gp;
  }

  // Equip armor, shield, and the main weapon.
  const canWearArmor = (idx: string) => {
    const kind = armorKind(srd, idx);
    return !!kind && armor.has(`${kind}-armor`);
  };
  const proficientWeapon = (idx: string) => {
    const cats = equipmentCategories(srd, idx);
    return (cats.includes("simple-weapons") && weapons.has("simple-weapons")) || (cats.includes("martial-weapons") && weapons.has("martial-weapons")) || weapons.has(idx);
  };
  const carriedWeapons = items.filter((i) => i.srdIndex && isWeapon(srd, i.srdIndex)).map((i) => i.srdIndex as string);
  const mainWeapon = (MAIN_WEAPON[cls] ?? []).find((w) => carriedWeapons.includes(w)) ?? carriedWeapons[0];
  if (archer && carriedWeapons.includes("longbow")) {
    // archer wish: prefer the bow in hand.
  }
  const main = archer && carriedWeapons.includes("longbow") ? "longbow" : mainWeapon;
  const twoHanded = main ? weaponProps(srd, main).includes("two-handed") : false;
  for (const i of items) {
    if (!i.srdIndex) continue;
    if (isArmor(srd, i.srdIndex) && canWearArmor(i.srdIndex)) i.equipped = true;
    else if (isShield(srd, i.srdIndex) && armor.has("shields") && !twoHanded) i.equipped = true;
    else if (i.srdIndex === main) i.equipped = true;
  }

  // Weapon Mastery.
  const masteryCount = classSpecific.weapon_mastery ?? FIXED_MASTERY_COUNT[cls] ?? 0;
  const masteryOk = (idx: string) => {
    if (!weaponMastery(srd, idx) || !proficientWeapon(idx)) return false;
    const cats = equipmentCategories(srd, idx);
    const props = weaponProps(srd, idx);
    if (cls === "barbarian") return cats.includes("melee-weapons");
    if (cls === "rogue") return props.includes("finesse") || props.includes("light");
    return true;
  };
  const masteryOrder = [...(main ? [main] : []), ...(MASTERY_PREF[cls] ?? []), ...carriedWeapons];
  const weaponMasteries: string[] = [];
  for (const w of masteryOrder) {
    if (weaponMasteries.length >= masteryCount) break;
    if (carriedWeapons.includes(w) && masteryOk(w) && !weaponMasteries.includes(w)) weaponMasteries.push(w);
  }

  // ---- Spellcasting -----------------------------------------------------
  let spellcasting: CharacterSheetInput["spellcasting"];
  const isCaster = CASTER_CLASSES.has(cls) && !!row?.spellcasting;
  if (isCaster) {
    const info = slotsFromRow(row, cls === "warlock");
    const loadout = LOADOUT[cls];
    const cantripsKnown = info.cantrips + bonusCantrips;
    const exclude = new Set<string>([...extraCantrips, ...alwaysPrepared]);
    const cantrips = chooseCantrips(srd, cls, loadout, cantripsKnown, exclude, rng);
    let prepared: string[];
    if (cls === "wizard") {
      const bookSize = 6 + 2 * (level - 1);
      const spellbook = chooseSpells(srd, cls, loadout, bookSize, info.maxLevel, exclude, rng);
      prepared = spellbook.slice(0, info.prepared);
      const book = items.find((i) => i.srdIndex === "spellbook");
      const names = spellbook.map((s) => getRec(srd, "spells", s)?.name ?? titleCase(s));
      if (book) book.notes = `Spells: ${names.join(", ")}`;
      else items.push({ name: "Spellbook", srdIndex: "spellbook", quantity: 1, equipped: false, attuned: false, notes: `Spells: ${names.join(", ")}` });
    } else {
      prepared = chooseSpells(srd, cls, loadout, info.prepared, info.maxLevel, exclude, rng);
    }
    spellcasting = {
      ability: CASTING_ABILITY[cls] ?? "int",
      cantrips: dedupe([...extraCantrips, ...cantrips]),
      prepared,
      alwaysPrepared: dedupe(keepExisting(srd, alwaysPrepared)),
      slots: info.slots,
      ...(info.pactSlots ? { pactSlots: info.pactSlots } : {}),
    };
  } else if (extraCantrips.length || alwaysPrepared.length) {
    spellcasting = {
      ability: bestOf(scores, dedupe(spellAbilityCandidates.length ? spellAbilityCandidates : ["int", "wis", "cha"]) as AbilityName[]),
      cantrips: dedupe(keepExisting(srd, extraCantrips)),
      prepared: [],
      alwaysPrepared: dedupe(keepExisting(srd, alwaysPrepared)),
      slots: {},
    };
  }

  // ---- Identity, HP, personality ---------------------------------------
  const name = opts.name?.trim() || randomName(srd, species, rng);
  const takenIds = new Set(party.map((p) => p.id));
  let id = slugify(name);
  for (let n = 2; takenIds.has(id); n++) id = `${slugify(name)}-${n}`;
  const alignment = normAlignment(opts.alignment) ?? pickFrom(rng, NON_EVIL_ALIGNMENTS);
  const sizeRaw: string | undefined = speciesRec.size ?? speciesRec.size_options?.from?.options?.find((o: Rec) => o.size === "Medium")?.size ?? "Medium";
  const sizeStr = String(sizeRaw).toLowerCase().split(/\s|or/)[0];
  const size = (SIZES as readonly string[]).includes(sizeStr) ? (sizeStr as (typeof SIZES)[number]) : "medium";
  const hp = hitPointsFor(die, level, mods.con, hpPerLevelBonus);
  const personality = generatePersonality(background, cls, rng);
  const lineageLabel = lineageRec ? String(lineageRec.name).replace(/^[^:]+:\s*/, "") : undefined;
  const appearance = generateAppearance(species, rng, lineageLabel ? `lineage: ${lineageLabel}` : undefined);

  const sheet: CharacterSheetInput = {
    id,
    name,
    controller: opts.controller,
    ...(opts.model ? { model: opts.model } : {}),
    species,
    ...(lineage ? { lineage } : {}),
    size,
    speed: finalSpeed,
    background,
    alignment,
    classes: [{ class: cls, level, ...(subclass ? { subclass } : {}) }],
    xp: 0,
    abilities: scores,
    proficiencies: {
      saves,
      skills: [...skills],
      expertise: [...expertise],
      armor: [...armor],
      weapons: [...weapons],
      tools: [...tools],
      languages: [...languages],
    },
    weaponMasteries,
    hp: { max: hp, current: hp, temp: 0 },
    hitDice: [{ die, total: level, used: 0 }],
    deathSaves: { successes: 0, failures: 0 },
    conditions: [],
    exhaustion: 0,
    heroicInspiration: false,
    features,
    feats,
    equipment: items.map((i) => ({ name: i.name, srdIndex: i.srdIndex, quantity: i.quantity, equipped: i.equipped, attuned: false, ...(i.notes ? { notes: i.notes } : {}) })),
    coins: { cp: 0, sp: 0, ep: 0, gp, pp: 0 },
    ...(spellcasting ? { spellcasting } : {}),
    personality: {
      traits: personality.traits,
      ideals: personality.ideals,
      bonds: personality.bonds,
      flaws: personality.flaws,
      appearance,
      backstory: "",
      secrets: [],
      goals: personality.goals,
      voice: "",
    },
    notes: "",
  };
  return CharacterSheet.parse(sheet);
}

export function generateParty(srd: Srd, size: number, opts: { level?: number; rng?: () => number; controller?: "agent" } = {}): CharacterSheet[] {
  const rng = opts.rng ?? Math.random;
  const party: CharacterSheet[] = [];
  for (let i = 0; i < size; i++) {
    const role = PARTY_ROLES[Math.min(i, PARTY_ROLES.length - 1)];
    const taken = party.map((p) => p.classes[0].class);
    const candidates = role.classes.filter((c) => !taken.includes(c));
    const cls = candidates.length ? pickFrom(rng, candidates) : pickDiverse(rng, CLASSES, taken);
    party.push(generateCharacter(srd, { class: cls, level: opts.level ?? 1, controller: opts.controller ?? "agent", rng, party }));
  }
  return party;
}

function normAlignment(a: string | undefined): string | undefined {
  if (!a) return undefined;
  const v = a.trim().toLowerCase().replace(/\s+/g, "-");
  const short: Record<string, string> = { lg: "lawful-good", ng: "neutral-good", cg: "chaotic-good", ln: "lawful-neutral", n: "neutral", tn: "neutral", cn: "chaotic-neutral", le: "lawful-evil", ne: "neutral-evil", ce: "chaotic-evil" };
  return short[v] ?? (v === "true-neutral" ? "neutral" : v);
}

function dedupe<T>(arr: T[]): T[] {
  return [...new Set(arr)];
}

function pickDistinctFrom<T>(rng: () => number, arr: readonly T[], n: number): T[] {
  const pool = [...arr];
  const out: T[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}
