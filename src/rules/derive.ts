/**
 * Derived statistics computed from a stored CharacterSheet (2024 rules).
 * Nothing here is persisted; call `derive(sheet)` whenever you need numbers.
 */
import type { AbilityName, CharacterSheet, Feature, SkillName } from "./schema.js";
import { AbilityName as AbilityEnum, SkillName as SkillEnum } from "./schema.js";
import {
  ARMOR, CASTER_KIND, CLASS_HIT_DIE, FULL_CASTER_SLOTS, PACT_SLOTS, PROFICIENCY_BONUS,
  SKILL_ABILITY, findArmor, findWeapon, slugIndex,
  type ArmorEntry, type WeaponEntry,
} from "./tables.js";

export interface WeaponAttack {
  name: string;
  index: string;
  /** Ability used for the attack */
  ability: AbilityName;
  /** e.g. "+5" */
  toHit: string;
  toHitBonus: number;
  /** e.g. "1d8+3 slashing" */
  damage: string;
  /** Two-handed damage for versatile weapons, e.g. "1d10+3 slashing" */
  versatileDamage?: string;
  damageType: string;
  properties: string[];
  range?: string;
  /** Mastery property name (e.g. "Sap"), present when the sheet lists the weapon in weaponMasteries */
  mastery?: string;
  proficient: boolean;
}

export interface Derived {
  level: number;
  proficiencyBonus: number;
  abilityMods: Record<AbilityName, number>;
  saves: Record<AbilityName, number>;
  skills: Record<SkillName, number>;
  passive: { perception: number; investigation: number; insight: number };
  initiative: number;
  ac: number;
  /** How the AC was computed, e.g. "Chain Mail + Shield" */
  acSource: string;
  /** Speed after armor Strength penalty and exhaustion */
  speed: number;
  expectedMaxHp: number;
  hitDice: string;
  spellSaveDc?: number;
  spellAttackBonus?: number;
  /** Slots the class levels should grant, keyed by spell level ("1".."9") */
  expectedSlots: Record<string, number>;
  expectedPactSlots?: { level: number; count: number };
  attacks: WeaponAttack[];
  carryingCapacity: number;
  /** Mismatches between stored and expected values, for the DM to review */
  warnings: string[];
}

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function totalLevel(sheet: CharacterSheet): number {
  return sheet.classes.reduce((n, c) => n + c.level, 0);
}

export function proficiencyBonusForLevel(level: number): number {
  return PROFICIENCY_BONUS[Math.min(20, Math.max(1, level))];
}

export function fmtBonus(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

function hasFeat(sheet: CharacterSheet, feat: string): boolean {
  return sheet.feats.some((f) => slugIndex(f) === feat);
}

function classLevel(sheet: CharacterSheet, cls: string): number {
  return sheet.classes.filter((c) => slugIndex(c.class) === cls).reduce((n, c) => n + c.level, 0);
}

function subclassOf(sheet: CharacterSheet, cls: string): string | undefined {
  const c = sheet.classes.find((c) => slugIndex(c.class) === cls);
  return c?.subclass ? slugIndex(c.subclass) : undefined;
}

/** Equipped armor and shield entries from the sheet's equipment. */
export function equippedArmor(sheet: CharacterSheet): { armor?: ArmorEntry; shield?: ArmorEntry } {
  let armor: ArmorEntry | undefined;
  let shield: ArmorEntry | undefined;
  for (const item of sheet.equipment) {
    if (!item.equipped) continue;
    const entry = (item.srdIndex && findArmor(item.srdIndex)) || findArmor(item.name);
    if (!entry) continue;
    if (entry.category === "shield") shield ??= entry;
    else armor ??= entry;
  }
  return { armor, shield };
}

export function computeAc(sheet: CharacterSheet, mods: Record<AbilityName, number>): { ac: number; source: string } {
  if (sheet.acOverride !== undefined) return { ac: sheet.acOverride, source: "override" };
  const { armor, shield } = equippedArmor(sheet);
  const shieldBonus = shield ? shield.ac : 0;
  const shieldTag = shield ? " + Shield" : "";

  if (armor) {
    const dex = armor.dexCap === undefined ? mods.dex : Math.min(mods.dex, armor.dexCap);
    return { ac: armor.ac + dex + shieldBonus, source: `${armor.name}${shieldTag}` };
  }

  // No armor: pick the best of the available unarmored calculations.
  const options: { ac: number; source: string }[] = [
    { ac: 10 + mods.dex + shieldBonus, source: `Unarmored${shieldTag}` },
  ];
  if (classLevel(sheet, "barbarian") > 0) {
    options.push({ ac: 10 + mods.dex + mods.con + shieldBonus, source: `Unarmored Defense (Barbarian)${shieldTag}` });
  }
  if (classLevel(sheet, "monk") > 0 && !shield) {
    options.push({ ac: 10 + mods.dex + mods.wis, source: "Unarmored Defense (Monk)" });
  }
  if (subclassOf(sheet, "sorcerer") === "draconic-sorcery" && classLevel(sheet, "sorcerer") >= 3) {
    options.push({ ac: 10 + mods.dex + mods.cha + shieldBonus, source: `Draconic Resilience${shieldTag}` });
  }
  return options.reduce((best, o) => (o.ac > best.ac ? o : best));
}

/**
 * Expected maximum HP: first level of the first class gets the full die,
 * every other level gets the die average rounded up; Con modifier per level
 * (each level contributes at least 1). Adds Tough feat and Draconic
 * Resilience bonuses.
 */
export function expectedMaxHp(sheet: CharacterSheet, opts: { average?: boolean } = { average: true }): number {
  const con = abilityMod(sheet.abilities.con);
  // Only the fixed (average) value is deterministic; a rolled total cannot be reconstructed.
  void opts;
  let hp = 0;
  sheet.classes.forEach((c, i) => {
    const die = CLASS_HIT_DIE[slugIndex(c.class)] ?? 8;
    const avg = die / 2 + 1;
    for (let lvl = 1; lvl <= c.level; lvl++) {
      const base = i === 0 && lvl === 1 ? die : avg;
      hp += Math.max(1, base + con);
    }
  });
  const level = totalLevel(sheet);
  if (hasFeat(sheet, "tough")) hp += 2 * level;
  const sorc = classLevel(sheet, "sorcerer");
  if (sorc >= 3 && subclassOf(sheet, "sorcerer") === "draconic-sorcery") hp += sorc;
  return hp;
}

/** Spell slots expected from the character's class levels (multiclass rules, 2024). */
export function expectedSlots(sheet: CharacterSheet): { slots: Record<string, number>; pact?: { level: number; count: number } } {
  let casterLevel = 0;
  let casterClasses = 0;
  let pact: { level: number; count: number } | undefined;
  for (const c of sheet.classes) {
    const kind = CASTER_KIND[slugIndex(c.class)] ?? "none";
    if (kind === "full") { casterLevel += c.level; casterClasses++; }
    else if (kind === "half") { casterLevel += Math.ceil(c.level / 2); casterClasses++; }
    else if (kind === "pact") {
      const [count, level] = PACT_SLOTS[Math.min(20, c.level)];
      pact = { level, count };
    }
  }
  const slots: Record<string, number> = {};
  if (casterClasses > 0 && casterLevel > 0) {
    const row = FULL_CASTER_SLOTS[Math.min(20, casterLevel)];
    row.forEach((n, i) => { if (n > 0) slots[String(i + 1)] = n; });
  }
  return { slots, pact };
}

function weaponProficient(sheet: CharacterSheet, w: WeaponEntry): boolean {
  const profs = sheet.proficiencies.weapons.map(slugIndex);
  if (profs.length === 0) return true;
  return profs.some((p) =>
    p === w.index || p === `${w.category}-weapons` || p === w.category ||
    p === `${w.category}-${w.kind}-weapons` || p === "all-weapons" || p === `${w.index}s`,
  );
}

export function weaponAttacks(sheet: CharacterSheet, mods: Record<AbilityName, number>, prof: number): WeaponAttack[] {
  const out: WeaponAttack[] = [];
  const masteries = new Set(sheet.weaponMasteries.map(slugIndex));
  for (const item of sheet.equipment) {
    if (!item.equipped) continue;
    const w = (item.srdIndex && findWeapon(item.srdIndex)) || findWeapon(item.name);
    if (!w) continue;
    const finesse = w.properties.includes("finesse");
    const ranged = w.kind === "ranged" && !w.properties.includes("thrown");
    let ability: AbilityName;
    if (ranged) ability = "dex";
    else if (finesse) ability = mods.dex > mods.str ? "dex" : "str";
    else if (w.kind === "ranged") ability = "dex"; // thrown ranged weapons (darts)
    else ability = "str";
    const proficient = weaponProficient(sheet, w);
    const toHit = mods[ability] + (proficient ? prof : 0);
    const dmgMod = mods[ability] === 0 ? "" : fmtBonus(mods[ability]);
    const attack: WeaponAttack = {
      name: item.name,
      index: w.index,
      ability,
      toHit: fmtBonus(toHit),
      toHitBonus: toHit,
      damage: `${w.damage}${dmgMod} ${w.damageType}`,
      damageType: w.damageType,
      properties: [...w.properties],
      proficient,
    };
    if (w.versatile) attack.versatileDamage = `${w.versatile}${dmgMod} ${w.damageType}`;
    if (w.range) attack.range = `${w.range[0]}/${w.range[1]} ft`;
    if (masteries.has(w.index)) attack.mastery = w.mastery;
    out.push(attack);
  }
  return out;
}

export function derive(sheet: CharacterSheet): Derived {
  const level = totalLevel(sheet);
  const prof = proficiencyBonusForLevel(level);
  const mods = Object.fromEntries(
    AbilityEnum.options.map((a) => [a, abilityMod(sheet.abilities[a])]),
  ) as Record<AbilityName, number>;

  const saves = Object.fromEntries(
    AbilityEnum.options.map((a) => [a, mods[a] + (sheet.proficiencies.saves.includes(a) ? prof : 0)]),
  ) as Record<AbilityName, number>;

  const jack = classLevel(sheet, "bard") >= 2 ? Math.floor(prof / 2) : 0;
  const skills = Object.fromEntries(
    SkillEnum.options.map((s) => {
      const base = mods[SKILL_ABILITY[s]];
      const bonus = sheet.proficiencies.expertise.includes(s) ? prof * 2
        : sheet.proficiencies.skills.includes(s) ? prof : jack;
      return [s, base + bonus];
    }),
  ) as Record<SkillName, number>;

  const passive = {
    perception: 10 + skills.perception,
    investigation: 10 + skills.investigation,
    insight: 10 + skills.insight,
  };

  const initiative = mods.dex + (hasFeat(sheet, "alert") ? prof : 0) + (jack && !hasFeat(sheet, "alert") ? jack : 0);

  const { ac, source: acSource } = computeAc(sheet, mods);

  const { armor } = equippedArmor(sheet);
  let speed = sheet.speed;
  if (armor?.strength && sheet.abilities.str < armor.strength) speed -= 10;
  speed = Math.max(0, speed - 5 * sheet.exhaustion);

  const expected = expectedSlots(sheet);
  const warnings: string[] = [];
  const expHp = expectedMaxHp(sheet);
  if (sheet.hp.max < expHp - level) warnings.push(`Max HP ${sheet.hp.max} is low for the build (expected about ${expHp}).`);
  if (sheet.hp.max > expHp + 2 * level) warnings.push(`Max HP ${sheet.hp.max} is high for the build (expected about ${expHp}).`);
  if (sheet.spellcasting) {
    for (const [lvl, n] of Object.entries(expected.slots)) {
      const have = sheet.spellcasting.slots[lvl]?.max ?? 0;
      if (have !== n) warnings.push(`Level ${lvl} slots: sheet has ${have}, class levels grant ${n}.`);
    }
    if (expected.pact && sheet.spellcasting.pactSlots?.max !== expected.pact.count) {
      warnings.push(`Pact slots: sheet has ${sheet.spellcasting.pactSlots?.max ?? 0}, warlock level grants ${expected.pact.count}.`);
    }
  } else if (Object.keys(expected.slots).length > 0 || expected.pact) {
    warnings.push("Class levels grant spellcasting but the sheet has no spellcasting block.");
  }
  const totalHd = sheet.hitDice.reduce((n, h) => n + h.total, 0);
  if (totalHd !== level) warnings.push(`Hit dice total ${totalHd} does not match level ${level}.`);

  const derived: Derived = {
    level,
    proficiencyBonus: prof,
    abilityMods: mods,
    saves,
    skills,
    passive,
    initiative,
    ac,
    acSource,
    speed,
    expectedMaxHp: expHp,
    hitDice: sheet.hitDice.map((h) => `${h.total - h.used}/${h.total} d${h.die}`).join(", ") || "none",
    expectedSlots: expected.slots,
    expectedPactSlots: expected.pact,
    attacks: weaponAttacks(sheet, mods, prof),
    carryingCapacity: sheet.abilities.str * (sheet.size === "tiny" ? 7.5 : sheet.size === "large" ? 30 : sheet.size === "huge" ? 60 : sheet.size === "gargantuan" ? 120 : 15),
    warnings,
  };
  if (sheet.spellcasting) {
    const m = mods[sheet.spellcasting.ability];
    derived.spellSaveDc = 8 + prof + m;
    derived.spellAttackBonus = prof + m;
  }
  return derived;
}

// ---------------------------------------------------------------------------
// Rendering

const ABILITY_LABEL: Record<AbilityName, string> = { str: "STR", dex: "DEX", con: "CON", int: "INT", wis: "WIS", cha: "CHA" };

function titleCase(s: string): string {
  return s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function featureLine(f: Feature): string {
  const uses = f.uses ? ` (${f.uses.max - f.uses.used}/${f.uses.max}, ${f.uses.recharge.replace("_", " ")})` : "";
  return `- **${f.name}**${uses} [${f.source}]: ${f.description}`;
}

function renderCore(sheet: CharacterSheet, d: Derived, opts: { includePrivate: boolean }): string {
  const lines: string[] = [];
  const classes = sheet.classes.map((c) => `${titleCase(c.class)}${c.subclass ? ` (${titleCase(c.subclass)})` : ""} ${c.level}`).join(" / ");
  lines.push(`# ${sheet.name} (${sheet.id})`);
  lines.push(`${titleCase(sheet.species)}${sheet.lineage ? ` (${titleCase(sheet.lineage)})` : ""} ${classes}, level ${d.level}, XP ${sheet.xp}. ${titleCase(sheet.background)} background, ${sheet.alignment}. ${titleCase(sheet.size)}, controlled by ${sheet.controller}.`);
  lines.push("");

  lines.push("## Abilities");
  lines.push(AbilityEnum.options.map((a) => `${ABILITY_LABEL[a]} ${sheet.abilities[a]} (${fmtBonus(d.abilityMods[a])})`).join(" | "));
  lines.push(`Proficiency bonus ${fmtBonus(d.proficiencyBonus)}`);
  lines.push("");

  lines.push("## Saves");
  lines.push(AbilityEnum.options.map((a) => `${ABILITY_LABEL[a]} ${fmtBonus(d.saves[a])}${sheet.proficiencies.saves.includes(a) ? "*" : ""}`).join(" | "));
  lines.push("");

  lines.push("## Skills");
  lines.push(SkillEnum.options.map((s) => {
    const mark = sheet.proficiencies.expertise.includes(s) ? "**" : sheet.proficiencies.skills.includes(s) ? "*" : "";
    return `${titleCase(s)} ${fmtBonus(d.skills[s])}${mark}`;
  }).join(" | "));
  lines.push(`(* proficient, ** expertise) Passive Perception ${d.passive.perception}, Investigation ${d.passive.investigation}, Insight ${d.passive.insight}`);
  lines.push("");

  lines.push("## Combat");
  const hpLine = `HP ${sheet.hp.current}/${sheet.hp.max}${sheet.hp.temp ? ` (+${sheet.hp.temp} temp)` : ""}`;
  lines.push(`AC ${d.ac} (${d.acSource}) | ${hpLine} | Speed ${d.speed} ft | Initiative ${fmtBonus(d.initiative)} | Hit dice ${d.hitDice}`);
  const status: string[] = [];
  if (sheet.conditions.length) status.push(`Conditions: ${sheet.conditions.join(", ")}`);
  if (sheet.exhaustion) status.push(`Exhaustion ${sheet.exhaustion} (-${2 * sheet.exhaustion} to d20 tests)`);
  if (sheet.hp.current <= 0) status.push(`Death saves: ${sheet.deathSaves.successes} successes, ${sheet.deathSaves.failures} failures`);
  if (sheet.heroicInspiration) status.push("Heroic Inspiration available");
  if (sheet.spellcasting?.concentratingOn) status.push(`Concentrating on ${sheet.spellcasting.concentratingOn}`);
  if (status.length) lines.push(status.join(" | "));
  if (d.attacks.length) {
    lines.push("Attacks:");
    for (const a of d.attacks) {
      const extras: string[] = [];
      if (a.versatileDamage) extras.push(`two-handed ${a.versatileDamage}`);
      if (a.range) extras.push(`range ${a.range}`);
      if (a.mastery) extras.push(`mastery: ${a.mastery}`);
      if (!a.proficient) extras.push("not proficient");
      lines.push(`- ${a.name}: ${a.toHit} to hit, ${a.damage}${extras.length ? ` (${extras.join("; ")})` : ""}`);
    }
  }
  lines.push("");

  if (sheet.features.length) {
    lines.push("## Features");
    for (const f of sheet.features) lines.push(featureLine(f));
    lines.push("");
  }
  if (sheet.feats.length) {
    lines.push(`Feats: ${sheet.feats.map(titleCase).join(", ")}`);
    lines.push("");
  }

  if (sheet.spellcasting) {
    const sc = sheet.spellcasting;
    lines.push("## Spellcasting");
    lines.push(`Ability ${ABILITY_LABEL[sc.ability]} | Spell save DC ${d.spellSaveDc} | Spell attack ${fmtBonus(d.spellAttackBonus ?? 0)}`);
    const slotStr = Object.entries(sc.slots)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([lvl, s]) => `L${lvl} ${s.max - s.used}/${s.max}`)
      .join(", ");
    if (slotStr) lines.push(`Slots: ${slotStr}`);
    if (sc.pactSlots) lines.push(`Pact slots: ${sc.pactSlots.max - sc.pactSlots.used}/${sc.pactSlots.max} (level ${sc.pactSlots.level})`);
    if (sc.cantrips.length) lines.push(`Cantrips: ${sc.cantrips.map(titleCase).join(", ")}`);
    if (sc.prepared.length) lines.push(`Prepared: ${sc.prepared.map(titleCase).join(", ")}`);
    if (sc.alwaysPrepared.length) lines.push(`Always prepared: ${sc.alwaysPrepared.map(titleCase).join(", ")}`);
    lines.push("");
  }

  lines.push("## Equipment");
  if (sheet.equipment.length) {
    for (const it of sheet.equipment) {
      const q = it.quantity > 1 ? ` x${it.quantity}` : "";
      const tags = [it.equipped ? "equipped" : "", it.attuned ? "attuned" : ""].filter(Boolean).join(", ");
      lines.push(`- ${it.name}${q}${tags ? ` (${tags})` : ""}${it.notes ? ` - ${it.notes}` : ""}`);
    }
  } else {
    lines.push("- (nothing)");
  }
  const coins = Object.entries(sheet.coins).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(", ");
  lines.push(`Coins: ${coins || "none"} | Carrying capacity ${d.carryingCapacity} lb`);
  const profs = sheet.proficiencies;
  const profBits: string[] = [];
  if (profs.armor.length) profBits.push(`armor: ${profs.armor.join(", ")}`);
  if (profs.weapons.length) profBits.push(`weapons: ${profs.weapons.join(", ")}`);
  if (profs.tools.length) profBits.push(`tools: ${profs.tools.join(", ")}`);
  if (profs.languages.length) profBits.push(`languages: ${profs.languages.join(", ")}`);
  if (sheet.weaponMasteries.length) profBits.push(`weapon masteries: ${sheet.weaponMasteries.join(", ")}`);
  if (profBits.length) lines.push(`Proficiencies - ${profBits.join("; ")}`);
  lines.push("");

  const p = sheet.personality;
  lines.push("## Personality");
  if (p.appearance) lines.push(`Appearance: ${p.appearance}`);
  if (p.traits.length) lines.push(`Traits: ${p.traits.join("; ")}`);
  if (p.ideals.length) lines.push(`Ideals: ${p.ideals.join("; ")}`);
  if (p.bonds.length) lines.push(`Bonds: ${p.bonds.join("; ")}`);
  if (p.flaws.length) lines.push(`Flaws: ${p.flaws.join("; ")}`);
  if (p.backstory) lines.push(`Backstory: ${p.backstory}`);
  if (opts.includePrivate) {
    if (p.goals.length) lines.push(`Goals: ${p.goals.join("; ")}`);
    if (p.secrets.length) lines.push(`Secrets (private): ${p.secrets.join("; ")}`);
    if (p.voice) lines.push(`Voice: ${p.voice}`);
    if (sheet.notes) {
      lines.push("");
      lines.push("## Notes");
      lines.push(sheet.notes);
    }
  }
  if (d.warnings.length) {
    lines.push("");
    lines.push("## Sheet warnings");
    for (const w of d.warnings) lines.push(`- ${w}`);
  }
  return lines.join("\n").trimEnd() + "\n";
}

/** Full markdown sheet including secrets, goals, voice and notes (for the owner and DM). */
export function renderSheet(sheet: CharacterSheet, derived: Derived = derive(sheet)): string {
  return renderCore(sheet, derived, { includePrivate: true });
}

/** Markdown sheet without secrets, goals, voice guidance or private notes (for other seats). */
export function renderSheetPublic(sheet: CharacterSheet, derived: Derived = derive(sheet)): string {
  return renderCore(sheet, derived, { includePrivate: false });
}

export { ARMOR };
