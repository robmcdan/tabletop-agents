/**
 * Parse the coordinator's script output into individual speaker lines.
 *
 * The coordinator writes markdown like:
 *   **DM:** The door creaks open.
 *   **Steve:** "I go first."
 *   (privately) **Mara:** She nods at you.
 *   **Table:** Session 2 begins.
 * Continuation paragraphs without a speaker prefix belong to the previous
 * speaker. Names are resolved to seat ids through the roster.
 */
import type { RosterEntry, Seat, TableLine } from "./types.js";

const SPEAKER = /^\s*(\(privately\)\s*)?\*\*([^*\n]{1,80}?):?\*\*:?\s*/;

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function resolveSpeaker(name: string, roster: RosterEntry[]): { id: Seat; name: string } | null {
  const n = normalize(name);
  if (n === "dm" || n === "dungeon master" || n === "gm") return { id: "dm", name: "DM" };
  if (n === "table" || n === "coordinator") return { id: "table", name: "Table" };
  for (const r of roster) {
    if (normalize(r.id) === n || normalize(r.name) === n) return { id: r.id, name: r.name };
  }
  // First name match ("Bram" for "Bram Holloway")
  for (const r of roster) {
    const first = normalize(r.name).split(" ")[0];
    if (first && first === n) return { id: r.id, name: r.name };
  }
  return null;
}

export function parseScript(text: string, roster: RosterEntry[], ts: number, humanSeat: Seat): TableLine[] {
  const lines: TableLine[] = [];
  let current: { line: TableLine; buf: string[] } | null = null;
  const flush = () => {
    if (current) {
      const body = current.buf.join("\n").replace(/\n{3,}/g, "\n\n").trim();
      if (body) lines.push({ ...current.line, text: body });
    }
    current = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const m = SPEAKER.exec(raw);
    const who = m ? resolveSpeaker(m[2], roster) : null;
    if (m && who) {
      flush();
      const priv = Boolean(m[1]);
      current = {
        line: { speaker: who.id, speakerName: who.name, text: "", ts, private: priv, to: priv ? humanSeat : undefined },
        buf: [raw.slice(m[0].length)],
      };
    } else if (current) {
      // Continuation, including a bold NPC name inside DM narration.
      current.buf.push(raw);
    } else if (raw.trim()) {
      // Text before any speaker prefix: the coordinator speaking as the table.
      current = { line: { speaker: "table", speakerName: "Table", text: "", ts, private: false }, buf: [raw] };
    }
  }
  flush();
  return lines.flatMap((l) => (l.speaker === "dm" ? splitNpcSpeech(l, roster) : [l]));
}

const NPC_PREFIX = /^\s*\*\*([^*\n]{1,60}?):?\*\*:?\s*/;

/**
 * Inside a DM line, a paragraph that starts with a bold name is that NPC
 * speaking. Split it into its own line so the table shows "NPC (Ada Marsh):".
 * Bold names that belong to roster seats are left alone (the DM quoting a PC).
 */
export function splitNpcSpeech(line: TableLine, roster: RosterEntry[]): TableLine[] {
  const out: TableLine[] = [];
  let buf: string[] = [];
  const flushDm = () => {
    const text = buf.join("\n").trim();
    if (text) out.push({ ...line, text });
    buf = [];
  };
  for (const para of line.text.split(/\n{2,}/)) {
    const m = NPC_PREFIX.exec(para);
    if (m && !isRosterName(m[1], roster)) {
      flushDm();
      out.push({ ...line, speakerName: m[1].trim(), npc: true, text: para.slice(m[0].length).trim() });
    } else {
      buf.push(para);
    }
  }
  flushDm();
  return out.length ? out : [line];
}

function isRosterName(name: string, roster: RosterEntry[]): boolean {
  const n = normalize(name);
  if (n === "dm" || n === "table" || n === "dungeon master") return true;
  return roster.some((r) => normalize(r.name) === n || normalize(r.id) === n || normalize(r.name).split(" ")[0] === n);
}
