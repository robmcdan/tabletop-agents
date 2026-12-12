# Architecture

Tabletop Agents runs a 5E game (2024 rules, SRD 5.2.1 content) where every seat
at the table is either a human or a Claude agent. One **coordinator** agent is
the only thing the human talks to. The **Dungeon Master** and each **player
character** are subagents the coordinator spawns once per session and then
keeps talking to, so they remember the whole session. Everything durable lives
in plain files under `campaigns/<slug>/`.

## Runtime

```
browser  <-- WebSocket -->  src/server  <-->  src/engine (Claude Agent SDK query())
                                                  |-- coordinator (main agent)
                                                  |     |-- Agent / SendMessage
                                                  |     |-- dm        (subagent)
                                                  |     |-- <player>  (subagent, one per agent-controlled PC)
                                                  |     `-- scribe    (subagent, writes personality/backstory)
                                                  `-- mcp server "dnd" (src/tools): dice, SRD lookup, sheets, state, journals
```

* `src/engine/` wraps the Agent SDK: builds the coordinator prompt, the agent
  roster from character sheets, the tool server, hooks, and session resume.
* `src/server/` is a small HTTP + WebSocket server that serves `web/` and
  bridges `GameEvent`s to the browser.
* `web/` is a dependency-free single page app: the table transcript, a
  table composer, a private chat panel per agent seat, and sheet and world
  viewers.
* `src/rules/` is the deterministic rules engine (no LLM).
* `src/srd/` loads SRD 5.2.1 JSON from `data/srd/2024/` and indexes it.
* `src/chargen/` builds mechanically valid characters from SRD data.
* `src/campaign/` reads and writes the campaign directory.

## Modes

* `agent-dm`: a DM subagent runs the game. Players are agents plus one human.
* `human-dm`: the human is the DM. All players are agents. The human's text goes
  to the coordinator, which decides which players need to hear it, collects
  their actions, and returns them as a script:

  ```
  Steve: I kick the door in.
  Mara: (whispering to Steve) Wait, I hear something.
  ```

## Addressing

The box under the transcript always speaks at the table: it is the human's
character acting and talking in the scene, heard by everyone present. The UI
sends it with no `to`.

Private messages come only from a seat's panel in the Chats tab, which sends
`to: <seat>`:

* to the DM: out of character (rules, the world, a recap); the DM answers
  privately and nothing from it enters the scene
* to a player: a private word with that character, in character

There are no inline `@` prefixes; a table message that starts with `@dm` is
just the character talking.

## Campaign directory

```
campaigns/<slug>/
  campaign.json        name, mode, humanCharacterId?, premise, models, createdAt
  state.json           scene, location, inGameTime, sessionNumber, initiative, round,
                       agentIds (dm and per character), coordinatorSessionId
  world.md             shared setting knowledge every seat may read
  characters/<id>.json CharacterSheet (src/rules/schema.ts)
  characters/<id>.soul.md the character bible: who they are, how they talk and act,
                       what they think of the others; the player agent's primary identity
  journals/<id>.md     the character's own private memory, appended by its agent
  dm/notes.md          DM prep and running notes (DM only)
  dm/secrets.md        hidden plot facts (DM only)
  dm/npcs.md           NPC roster (DM only)
  log/session-NN.md    the table transcript, written by the server, readable by all
```

## Tool server ("dnd", in-process MCP)

Tool names as seen by agents are `mcp__dnd__<name>`.

| tool | who | purpose |
|---|---|---|
| `roll_dice` | all | `expr` like `1d20+5`, `adv`/`dis`, returns every die |
| `srd_search` | all | fuzzy search across SRD kinds |
| `srd_get` | all | full record by kind + index, rendered as markdown |
| `get_character` | all | read a sheet (derived stats included) |
| `update_character` | owner, dm | apply a JSON merge patch; validated against the schema |
| `adjust_hp` | owner, dm | damage/heal/temp with the 2024 rules applied |
| `spend_resource` | owner, dm | spell slot, hit die, feature use, item charge |
| `set_conditions` | owner, dm | add/remove conditions, exhaustion |
| `rest` | owner, dm | short or long rest for one or all characters |
| `read_journal` / `append_journal` | owner | private character memory |
| `read_soul` / `write_soul` / `append_soul` | owner (read, append), dm, scribe (write) | the character bible (soul.md); the core is written once and stays stable, change is appended under "Since then" |
| `read_log` | all | last N lines of the session transcript |
| `get_state` / `update_state` | dm, coordinator | scene, location, time, initiative, round |
| `roll_initiative` | dm | rolls for listed combatants, sorts, stores in state |
| `read_dm_notes` / `write_dm_notes` | dm | notes, secrets, npcs |
| `generate_character` | coordinator, dm, scribe | mechanical build via src/chargen |
| `level_up` | dm | applies level advancement to a sheet |

Ownership is enforced by a `PreToolUse` hook that checks the calling agent's
type against the `character_id` argument.

## Seats and memory

The coordinator spawns `dm` and one subagent per agent-controlled character at
the start of a session and records their agent ids in `state.json`. Each
following message to a seat is a `SendMessage` to the same agent, so the seat
keeps its conversation. On process restart the coordinator session is resumed
with `resume`; if a seat cannot be revived, it is spawned again and catches up
from its journal and the transcript.

A `SubagentStart` hook injects the seat's sheet, journal tail, and transcript
tail as additional context so a freshly spawned seat never starts blank.

## Game events (engine -> server -> browser)

```ts
type Seat = "coordinator" | "dm" | "human" | string; // string = character id

// One utterance of gameplay, split out of the coordinator's script by
// src/engine/script.ts. The browser renders these as the table chat.
interface TableLine {
  speaker: Seat;        // "dm" | "table" | "human" | <character id>
  speakerName: string;
  text: string;         // markdown
  ts: number;
  private: boolean;     // a note between the human and one seat
  npc?: boolean;        // the DM voicing a creature; speakerName is its name
  kind?: string;        // what it is ("widow", "monster"), from the DM's label
  to?: Seat;
}

type GameEvent =
  | { type: "ready"; snapshot: Snapshot }
  | { type: "line"; line: TableLine }
  | { type: "message"; from: Seat; text: string; ts: number; kind: "text" | "tool" | "system" }
  | { type: "stream"; from: Seat; delta: string }
  | { type: "status"; from: Seat; state: "idle" | "thinking" | "tool"; detail?: string }
  | { type: "sheet"; sheet: CharacterSheet }
  | { type: "state"; state: CampaignState }
  | { type: "turn_end"; costUsd: number }
  | { type: "error"; message: string };

interface Snapshot {
  campaign: Campaign;
  state: CampaignState;
  roster: { id: Seat; name: string; role: "coordinator" | "dm" | "player"; controller: "agent" | "human" }[];
  sheets: CharacterSheet[];
  log: { from: Seat; text: string; ts: number }[];
  lines: TableLine[];   // gameplay feed rebuilt from the transcript
}

`message` events carry a seat's raw output (what a subagent said to the
coordinator). They are for watching an agent work, not for gameplay; the
`line` events are the game.
```

Browser -> server:

```ts
type ClientCommand =
  | { type: "say"; text: string; to?: Seat | Seat[] }   // default: whole table
  | { type: "interrupt" }
  | { type: "refresh" };
```

## Turn protocol (coordinator)

agent-dm mode, each beat:

1. Human input arrives. Coordinator forwards it to the DM (plus any seat
   addressed directly).
2. DM narrates and asks players for actions. Coordinator forwards the DM's
   narration to every player seat in parallel, relaying each reply to the table
   as `Name: ...`.
3. Coordinator sends the players' actions back to the DM, which resolves them
   with rolls and rules tools, then narrates the result.
4. Coordinator posts the DM's narration to the table and waits for the human.

human-dm mode: the human's narration goes to the players; the coordinator
returns the script of their actions. Private notes (sent from a player's panel)
go only to that seat and that seat's reply is returned privately.

The coordinator never invents a character's words. It relays.
