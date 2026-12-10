/**
 * Resource bookkeeping: spell slots, hit dice, feature uses, conditions,
 * exhaustion. Every function is pure: it returns a new validated sheet and
 * throws a readable Error when the action is not allowed.
 */
import { CharacterSheet, Condition, type CharacterSheet as Sheet, type Condition as Cond } from "./schema.js";

export function cloneSheet(sheet: Sheet): Sheet {
  return structuredClone(sheet);
}

/** Re-validate a mutated sheet so callers always get a schema-conformant object. */
export function validateSheet(sheet: Sheet): Sheet {
  return CharacterSheet.parse(sheet);
}

export function spendSlot(sheet: Sheet, level: number, opts: { pact?: boolean } = {}): Sheet {
  const s = cloneSheet(sheet);
  const sc = s.spellcasting;
  if (!sc) throw new Error(`${s.name} has no spellcasting.`);
  const key = String(level);
  const regular = sc.slots[key];
  const usePact = opts.pact || ((!regular || regular.used >= regular.max) && sc.pactSlots && sc.pactSlots.level === level);
  if (usePact) {
    if (!sc.pactSlots) throw new Error(`${s.name} has no Pact Magic slots.`);
    if (sc.pactSlots.level !== level) throw new Error(`Pact slots are level ${sc.pactSlots.level}, not ${level}.`);
    if (sc.pactSlots.used >= sc.pactSlots.max) throw new Error(`No pact slots remaining.`);
    sc.pactSlots.used++;
    return validateSheet(s);
  }
  if (!regular || regular.max === 0) throw new Error(`No level ${level} slots on this sheet.`);
  if (regular.used >= regular.max) throw new Error(`No level ${level} slots remaining.`);
  regular.used++;
  return validateSheet(s);
}

export function restoreSlot(sheet: Sheet, level: number, opts: { pact?: boolean; count?: number } = {}): Sheet {
  const s = cloneSheet(sheet);
  const sc = s.spellcasting;
  if (!sc) throw new Error(`${s.name} has no spellcasting.`);
  const n = opts.count ?? 1;
  if (opts.pact) {
    if (!sc.pactSlots) throw new Error(`${s.name} has no Pact Magic slots.`);
    sc.pactSlots.used = Math.max(0, sc.pactSlots.used - n);
    return validateSheet(s);
  }
  const regular = sc.slots[String(level)];
  if (!regular) throw new Error(`No level ${level} slots on this sheet.`);
  regular.used = Math.max(0, regular.used - n);
  return validateSheet(s);
}

export function findFeature(sheet: Sheet, name: string) {
  const needle = name.trim().toLowerCase();
  return sheet.features.find((f) => f.name.toLowerCase() === needle)
    ?? sheet.features.find((f) => f.name.toLowerCase().includes(needle));
}

export function useFeature(sheet: Sheet, name: string): Sheet {
  const s = cloneSheet(sheet);
  const f = findFeature(s, name);
  if (!f) throw new Error(`${s.name} has no feature named "${name}".`);
  if (!f.uses) throw new Error(`"${f.name}" has no limited uses to spend.`);
  if (f.uses.used >= f.uses.max) throw new Error(`No uses of "${f.name}" remaining (${f.uses.max}/${f.uses.max} spent; recharges on ${f.uses.recharge.replace("_", " ")}).`);
  f.uses.used++;
  return validateSheet(s);
}

export function restoreFeature(sheet: Sheet, name: string, count?: number): Sheet {
  const s = cloneSheet(sheet);
  const f = findFeature(s, name);
  if (!f) throw new Error(`${s.name} has no feature named "${name}".`);
  if (!f.uses) throw new Error(`"${f.name}" has no limited uses.`);
  f.uses.used = count === undefined ? 0 : Math.max(0, f.uses.used - count);
  return validateSheet(s);
}

/** Mark one hit die as spent (no HP change). Returns the die size spent. */
export function spendHitDie(sheet: Sheet, die?: number): { sheet: Sheet; die: number } {
  const s = cloneSheet(sheet);
  const pool = s.hitDice
    .filter((h) => h.used < h.total && (die === undefined || h.die === die))
    .sort((a, b) => b.die - a.die);
  if (pool.length === 0) {
    throw new Error(die ? `No d${die} hit dice remaining.` : `No hit dice remaining.`);
  }
  pool[0].used++;
  return { sheet: validateSheet(s), die: pool[0].die };
}

export function setConditions(sheet: Sheet, add: string[] = [], remove: string[] = []): Sheet {
  const s = cloneSheet(sheet);
  const parse = (c: string): Cond => {
    const r = Condition.safeParse(c.trim().toLowerCase());
    if (!r.success) throw new Error(`Unknown condition "${c}". Valid: ${Condition.options.join(", ")}.`);
    return r.data;
  };
  const set = new Set<Cond>(s.conditions);
  for (const c of remove) set.delete(parse(c));
  for (const c of add) set.add(parse(c));
  s.conditions = Condition.options.filter((c) => set.has(c));
  return validateSheet(s);
}

export function setExhaustion(sheet: Sheet, level: number): Sheet {
  if (!Number.isInteger(level) || level < 0 || level > 6) throw new Error(`Exhaustion level must be 0-6, got ${level}.`);
  const s = cloneSheet(sheet);
  s.exhaustion = level;
  return validateSheet(s);
}

/** Consume one unit of an item (potion, scroll, ammunition). Removes the item at quantity 0. */
export function useItem(sheet: Sheet, name: string, count = 1): { sheet: Sheet; remaining: number; item: string } {
  const s = cloneSheet(sheet);
  const needle = name.trim().toLowerCase();
  const idx = s.equipment.findIndex((i) => i.name.toLowerCase() === needle || i.srdIndex === needle)
    ?? -1;
  const found = idx >= 0 ? idx : s.equipment.findIndex((i) => i.name.toLowerCase().includes(needle));
  if (found < 0) throw new Error(`${s.name} has no item named "${name}".`);
  const item = s.equipment[found];
  if (item.quantity < count) throw new Error(`Only ${item.quantity} x ${item.name} left.`);
  item.quantity -= count;
  const remaining = item.quantity;
  if (remaining === 0) s.equipment.splice(found, 1);
  return { sheet: validateSheet(s), remaining, item: item.name };
}
