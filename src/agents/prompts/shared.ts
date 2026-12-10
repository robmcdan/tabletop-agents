import type { RosterEntry } from "../../engine/types.js";

/** One line per seat, e.g. `- Mara (id: mara) — player, agent`. */
export function rosterLines(roster: RosterEntry[], filter?: (r: RosterEntry) => boolean): string {
  const rows = roster.filter((r) => r.role !== "coordinator" && (filter ? filter(r) : true));
  if (rows.length === 0) return "(none)";
  return rows
    .map((r) => `- ${r.name} (id: ${r.id}) — ${r.role === "dm" ? "Dungeon Master" : "player"}, ${r.controller}`)
    .join("\n");
}

/** Markdown sheets keyed by character id, each under its own labeled divider. */
export function sheetBlocks(sheets: Record<string, string>, roster: RosterEntry[], exclude?: string): string {
  const ids = Object.keys(sheets).filter((id) => id !== exclude);
  if (ids.length === 0) return "(none)";
  return ids
    .map((id) => {
      const name = roster.find((r) => r.id === id)?.name ?? id;
      return `--- ${name} (${id}) ---\n${sheets[id].trim()}`;
    })
    .join("\n\n");
}

/** A labeled block; falls back to a placeholder when the body is empty. */
export function block(label: string, body: string, empty = "(empty)"): string {
  const text = body.trim();
  return `=== ${label} ===\n${text.length > 0 ? text : empty}\n=== end ${label} ===`;
}

export function findName(roster: RosterEntry[], id: string | undefined): string | undefined {
  if (!id) return undefined;
  return roster.find((r) => r.id === id)?.name;
}
