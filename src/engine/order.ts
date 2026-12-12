/**
 * Who acts first in a beat. This is the one place turn priority is decided,
 * so a future scheme (per-seat model tiers, weighted randomness, "fastest
 * responder") is a change here rather than in the prompts.
 *
 * Combat follows the initiative tracker. Outside combat the situation picks
 * a stat to lead with, and ties fall back to rotation so the same character
 * is not always first.
 */
import type { CharacterSheet } from "../rules/schema.js";
import type { CampaignState } from "../campaign/types.js";
import { abilityMod } from "../rules/derive.js";

export const SITUATIONS = ["default", "social", "danger", "exploration", "puzzle", "combat"] as const;
export type Situation = (typeof SITUATIONS)[number];

export interface OrderInput {
  /** Agent-controlled player sheets, in roster (seating) order */
  seats: CharacterSheet[];
  situation: Situation;
  state: CampaignState;
  /** Seat the DM or another character addressed by name; goes first regardless */
  addressed?: string;
}

function rotate<T>(items: T[], startAfter: T | undefined): T[] {
  if (!startAfter) return items;
  const i = items.indexOf(startAfter);
  if (i < 0) return items;
  return [...items.slice(i + 1), ...items.slice(0, i + 1)];
}

/** Higher is earlier. Returns undefined when the situation has no stat preference. */
function priority(sheet: CharacterSheet, situation: Situation): number | undefined {
  const a = sheet.abilities;
  switch (situation) {
    case "social": return abilityMod(a.cha) * 2 + abilityMod(a.wis);
    case "danger": return abilityMod(a.dex) + (sheet.feats.includes("alert") ? 2 : 0);
    case "exploration": return abilityMod(a.wis) * 2 + abilityMod(a.int);
    case "puzzle": return abilityMod(a.int) * 2 + abilityMod(a.wis);
    default: return undefined;
  }
}

export function beatOrder(input: OrderInput): string[] {
  const { seats, situation, state, addressed } = input;
  const ids = seats.map((s) => s.id);
  let order: string[];

  if (situation === "combat" && state.inCombat && state.initiative.length) {
    const inTracker = state.initiative.filter((e) => e.kind === "pc").map((e) => e.id).filter((id) => ids.includes(id));
    order = [...inTracker, ...ids.filter((id) => !inTracker.includes(id))];
  } else {
    const rotated = rotate(ids, state.lastFirstSeat);
    const scored = seats.map((s) => ({ id: s.id, p: priority(s, situation) }));
    if (scored.every((x) => x.p === undefined)) {
      order = rotated;
    } else {
      // Stable sort by priority; rotation order breaks ties.
      order = [...rotated].sort((x, y) => (scored.find((s) => s.id === y)!.p ?? 0) - (scored.find((s) => s.id === x)!.p ?? 0));
    }
  }

  if (addressed && order.includes(addressed)) order = [addressed, ...order.filter((id) => id !== addressed)];
  return order;
}
