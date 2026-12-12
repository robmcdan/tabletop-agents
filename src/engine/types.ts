import type { CharacterSheet } from "../rules/schema.js";
import type { Campaign, CampaignState } from "../campaign/types.js";

/** "coordinator" | "dm" | "human" | <character id> */
export type Seat = string;

export interface RosterEntry {
  id: Seat;
  name: string;
  role: "coordinator" | "dm" | "player" | "helper";
  controller: "agent" | "human";
}

export interface LogLine {
  from: Seat;
  text: string;
  ts: number;
}

export interface Snapshot {
  campaign: Campaign;
  state: CampaignState;
  roster: RosterEntry[];
  sheets: CharacterSheet[];
  log: LogLine[];
  /** Gameplay feed rebuilt from the transcript, most recent last */
  lines: TableLine[];
}

/**
 * One utterance at the table, split out of the coordinator's script (or the
 * human's own input). This is the gameplay feed the browser renders as a chat.
 * `private` lines are notes between the human and one seat and belong in that
 * seat's private chat, not the table.
 */
export interface TableLine {
  /** "dm" | "table" | "human" | <character id> */
  speaker: Seat;
  speakerName: string;
  text: string;
  ts: number;
  private: boolean;
  /** For private lines: the seat on the other side of the note */
  to?: Seat;
  /** True when the DM is speaking as a non-player character; speakerName is the NPC's name */
  npc?: boolean;
  /** What kind of thing is speaking, as the DM labelled it: "NPC", "monster", "widow", "goblin"... */
  kind?: string;
  /** Posted straight from the seat's reply as it arrived, before the coordinator's script */
  live?: boolean;
}

export type GameEvent =
  | { type: "ready"; snapshot: Snapshot }
  | { type: "line"; line: TableLine }
  | { type: "message"; from: Seat; text: string; ts: number; kind: "text" | "tool" | "system" }
  | { type: "stream"; from: Seat; delta: string }
  | { type: "status"; from: Seat; state: "idle" | "thinking" | "tool"; detail?: string }
  | { type: "sheet"; sheet: CharacterSheet }
  | { type: "state"; state: CampaignState }
  /** costUsd is the running estimated total for the session, not the cost of this turn */
  | { type: "turn_end"; costUsd: number }
  | { type: "error"; message: string };

export type ClientCommand =
  | { type: "say"; text: string; to?: Seat | Seat[] }
  | { type: "interrupt" }
  | { type: "refresh" };

export interface GameEngine {
  start(): Promise<void>;
  stop(): Promise<void>;
  send(cmd: Extract<ClientCommand, { type: "say" }>): void;
  interrupt(): Promise<void>;
  snapshot(): Snapshot;
  subscribe(listener: (event: GameEvent) => void): () => void;
}
