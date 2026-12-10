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
}

export type GameEvent =
  | { type: "ready"; snapshot: Snapshot }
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
