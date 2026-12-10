/**
 * Thin, defensive adapters over the Srd index for the character generator.
 * Everything here reads raw 5e-bits 2024 JSON shapes through `srd.get` /
 * `srd.list` and caches full-record lists per Srd instance.
 */
import type { Srd, SrdKind } from "../srd/index.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Rec = Record<string, any>;

const listCache = new WeakMap<object, Map<SrdKind, Rec[]>>();

/** Full records of a kind (list() may return summaries, so hydrate via get()). */
export function listAll(srd: Srd, kind: SrdKind): Rec[] {
  let perSrd = listCache.get(srd as unknown as object);
  if (!perSrd) {
    perSrd = new Map();
    listCache.set(srd as unknown as object, perSrd);
  }
  const hit = perSrd.get(kind);
  if (hit) return hit;
  const raw = (srd.list(kind) as unknown as unknown[]) ?? [];
  const full: Rec[] = [];
  for (const r of raw) {
    if (typeof r === "string") {
      const rec = srd.get<Rec>(kind, r);
      if (rec) full.push(rec);
    } else if (r && typeof r === "object") {
      const idx = (r as Rec).index as string | undefined;
      full.push((idx ? srd.get<Rec>(kind, idx) : undefined) ?? (r as Rec));
    }
  }
  perSrd.set(kind, full);
  return full;
}

export function getRec(srd: Srd, kind: SrdKind, index: string): Rec | undefined {
  return srd.get<Rec>(kind, index) ?? listAll(srd, kind).find((r) => r.index === index);
}

export function classLevelRows(srd: Srd, cls: string): Rec[] {
  return listAll(srd, "levels")
    .filter((r) => r.class?.index === cls && !r.subclass)
    .sort((a, b) => a.level - b.level);
}

export function classLevelRow(srd: Srd, cls: string, level: number): Rec | undefined {
  return classLevelRows(srd, cls).find((r) => r.level === level);
}

export function classSpells(srd: Srd, cls: string): Rec[] {
  return listAll(srd, "spells").filter((s) => Array.isArray(s.classes) && s.classes.some((c: Rec) => c.index === cls));
}

export function spellRecord(srd: Srd, index: string): Rec | undefined {
  return getRec(srd, "spells", index);
}

export function spellExists(srd: Srd, index: string): boolean {
  return !!spellRecord(srd, index);
}

export function featureRecord(srd: Srd, index: string): Rec | undefined {
  return getRec(srd, "features", index);
}

export function equipmentRecord(srd: Srd, index: string): Rec | undefined {
  return getRec(srd, "equipment", index);
}

export function categoryMembers(srd: Srd, category: string): string[] {
  const cat = getRec(srd, "equipment-categories", category);
  return Array.isArray(cat?.equipment) ? cat!.equipment.map((e: Rec) => e.index as string) : [];
}

export function equipmentCategories(srd: Srd, index: string): string[] {
  const rec = equipmentRecord(srd, index);
  return Array.isArray(rec?.equipment_categories) ? rec!.equipment_categories.map((c: Rec) => c.index as string) : [];
}

export function isWeapon(srd: Srd, index: string): boolean {
  return equipmentCategories(srd, index).includes("weapons");
}

export function isArmor(srd: Srd, index: string): boolean {
  const cats = equipmentCategories(srd, index);
  return cats.includes("armor") && !cats.includes("shields");
}

export function isShield(srd: Srd, index: string): boolean {
  return equipmentCategories(srd, index).includes("shields");
}

export function armorKind(srd: Srd, index: string): "light" | "medium" | "heavy" | undefined {
  const cats = equipmentCategories(srd, index);
  if (cats.includes("light-armor")) return "light";
  if (cats.includes("medium-armor")) return "medium";
  if (cats.includes("heavy-armor")) return "heavy";
  return undefined;
}

export function weaponProps(srd: Srd, index: string): string[] {
  const rec = equipmentRecord(srd, index);
  return Array.isArray(rec?.properties) ? rec!.properties.map((p: Rec) => p.index as string) : [];
}

export function weaponMastery(srd: Srd, index: string): string | undefined {
  return equipmentRecord(srd, index)?.mastery?.index;
}

export interface ItemDraft {
  name: string;
  srdIndex?: string;
  quantity: number;
  equipped: boolean;
  attuned: boolean;
  notes?: string;
}

export interface ResolvedEquipment {
  items: ItemDraft[];
  gp: number;
}

/**
 * Walk one starting-equipment option (the "multiple" / "counted_reference" /
 * "money" / "choice" tree used by classes.json and backgrounds.json).
 * `chooseFromCategory` resolves equipment-category references and nested
 * category choices to a concrete equipment index.
 */
export function resolveEquipmentOption(
  srd: Srd,
  option: Rec,
  chooseFromCategory: (category: string) => string | undefined,
): ResolvedEquipment {
  const out: ResolvedEquipment = { items: [], gp: 0 };
  const add = (index: string, count: number, note?: string) => {
    const rec = equipmentRecord(srd, index);
    if (!rec) {
      // Category reference disguised as an item (e.g. "holy-symbols").
      const members = categoryMembers(srd, index);
      if (members.length) {
        const chosen = chooseFromCategory(index) ?? members[0];
        add(chosen, count, note);
      } else {
        out.items.push({ name: titleCase(index), srdIndex: index, quantity: count, equipped: false, attuned: false, notes: note });
      }
      return;
    }
    const existing = out.items.find((i) => i.srdIndex === index && i.notes === note);
    if (existing) existing.quantity += count;
    else out.items.push({ name: rec.name as string, srdIndex: index, quantity: count, equipped: false, attuned: false, notes: note });
  };
  const walk = (node: Rec): void => {
    switch (node.option_type) {
      case "multiple":
        for (const item of node.items ?? []) walk(item);
        break;
      case "counted_reference":
        add(node.of.index, node.count ?? 1, node.of.note ? String(node.of.note) : undefined);
        break;
      case "reference":
        add(node.item.index, 1);
        break;
      case "money":
        if (String(node.unit).toLowerCase() === "gp") out.gp += node.count ?? 0;
        break;
      case "choice": {
        const choice = node.choice ?? node;
        const from = choice.from ?? {};
        if (from.option_set_type === "equipment_category" && from.equipment_category?.index) {
          const chosen = chooseFromCategory(from.equipment_category.index) ?? categoryMembers(srd, from.equipment_category.index)[0];
          if (chosen) add(chosen, 1);
        } else if (Array.isArray(from.options)) {
          // Try each nested option; take the first that resolves to something.
          for (const opt of from.options) {
            const before = out.items.length;
            walk(opt);
            if (out.items.length > before) break;
          }
        }
        break;
      }
      default:
        break;
    }
  };
  walk(option);
  return out;
}

export function titleCase(index: string): string {
  return index.split("-").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

/** Cap long rules text at a sentence boundary. */
export function clip(text: string | undefined, max = 1200): string {
  const t = (text ?? "").replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("\n"));
  return (end > max * 0.5 ? cut.slice(0, end + 1) : cut).trim() + " …";
}
