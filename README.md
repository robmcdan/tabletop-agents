# Tabletop Agents

Play Dungeons & Dragons (2024 rules) in your browser with AI agents at the
table. Be a player in a party of agents with an agent Dungeon Master, or run
the game yourself as DM for a party of agent players.

Everything runs locally. The game talks to Claude through the
[Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk); you bring an
Anthropic API key (or a Claude Code login).

## What it does

* **Two modes.** `agent-dm`: an agent runs the game and you play one
  character alongside agent-played party members. `human-dm`: you are the DM
  and the whole party is agents; their actions come back to you as a script.
* **One coordinator, many seats.** You only ever talk to the coordinator. It
  spawns the DM and each player character as a separate subagent, decides who
  needs to hear what, and relays replies word for word as `**Name:** ...`.
* **Talk to anyone.** Address the table, the DM, or one player (`@steve`, or
  pick seats in the composer). Private notes get private answers.
* **Real rules.** A deterministic rules engine handles dice, derived stats,
  AC, hit points, conditions, rests, spell slots, leveling, and initiative.
  Agents look up spells, monsters, items, feats and rules text from SRD 5.2.1.
* **Real characters.** A character generator builds mechanically correct
  2024 characters (species, background, origin feat, class, equipment, weapon
  mastery, spells). A scribe agent writes personality, backstory, secrets and
  voice. Player agents are told plainly that they are playing a character.
* **Campaign generation.** Give the worldbuilder a sentence or a page and it
  writes the world, a three-act arc, a session 1 plan, secrets and an NPC
  roster. Give it nothing and it invents one.
* **Quick start.** A library of ready-made characters and campaigns.
* **Memory.** Campaigns are directories of plain files: sheets, journals, DM
  notes, secrets, transcript. Seats keep their own conversation across turns;
  sessions resume where they left off.

## Setup

Requirements: Node 20 or newer.

```bash
npm install
npm start            # serves http://127.0.0.1:4321
npm start -- --open  # also opens the browser
```

The first time, the setup screen asks for an Anthropic API key. It is stored
in `~/.config/tabletop-agents/config.json` and never leaves your machine.
`ANTHROPIC_API_KEY` in the environment takes precedence. If you are logged in
to Claude Code, the SDK uses that login when no key is configured.

To try the interface without spending anything:

```bash
npm start -- --mock
```

## Cost and models

Each beat of play is several model calls: the coordinator, the DM, and every
agent player that acts. In testing, a beat with an Opus coordinator and DM
and Sonnet players cost roughly half a dollar to a dollar of API usage;
building a new campaign (worldbuilder plus a scribe per character) is about
the same again. Seats keep their own conversation, so later beats cost
about what earlier ones did.

Models are per campaign in `campaigns/<slug>/campaign.json` under
`models` (`coordinator`, `dm`, `player`, `scribe`). Values are Agent SDK
model aliases such as `opus`, `sonnet`, `haiku`, or full model ids. A
character sheet's `model` field overrides the player default for that seat.

## Playing

See [docs/PLAYING.md](docs/PLAYING.md).

## Layout

```
src/engine     one Agent SDK session per campaign; coordinator + subagents
src/agents     system prompts for coordinator, DM, player, scribe, worldbuilder
src/tools      the in-process tool server agents call (dice, SRD, sheets, state)
src/rules      deterministic 2024 rules engine
src/chargen    character and NPC generators
src/srd        SRD 5.2.1 loader, search and renderers
src/campaign   campaign directory store and management API
src/library    quick-start library loader
src/server     local HTTP + WebSocket server
web            browser interface (no build step)
data/srd/2024  SRD 5.2.1 data and rules text
library        ready-made characters and campaigns
campaigns      your campaigns (ignored by git)
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the pieces fit.

## Development

```bash
npm test          # vitest
npm run typecheck
npm run fetch-srd # re-download the pinned SRD data
```

## License

Code is MIT, see [LICENSE](LICENSE). Rules content is from the System
Reference Document 5.2.1 under CC-BY-4.0; see
[docs/ATTRIBUTION.md](docs/ATTRIBUTION.md). This project is 5E compatible and
is not affiliated with Wizards of the Coast.
