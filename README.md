# Tabletop Agents

Play 5E (2024 rules) in your browser with Claude agents at the table. Be a
player in a party of agents with an agent Dungeon Master, or run the game
yourself as DM for a party of agent players. Every seat has a character sheet,
a soul file, a journal, and a memory of the campaign.

Everything runs locally. The game talks to Claude through the
[Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk); you bring an
Anthropic API key (or a Claude Code login).

## What it does

* **Two modes.** `agent-dm`: an agent runs the game and you play one
  character alongside agent-played party members. `human-dm`: you are the DM
  and the whole party is agents; their actions come back to you as a script.
* **One coordinator, many seats.** You only ever talk to the coordinator. It
  spawns the DM and each player character as a separate subagent, decides who
  needs to hear what, and relays replies word for word.
* **A table you can read.** The game is one transcript: `DM:`, `NPC (name):`,
  each player, you. Dotted rows show who is being waited on. Private notes to
  the DM or a player live in their own collapsible chats.
* **Characters with a soul.** Every agent character has a soul file: who they
  are, what they want, what gets in their way, a dozen lines in their own
  voice, how they act. The agent plays from it and adds to it as the campaign
  changes them. A scribe agent writes one for every generated character.
* **Turns that make sense.** Players hear the DM together and answer in
  order, each knowing what the others said. Order comes from the moment:
  initiative in combat, the right ability for social, danger, exploration,
  or puzzle beats, rotation otherwise. Whoever is addressed by name goes
  first.
* **Real rules.** A deterministic rules engine handles dice, derived stats,
  AC, hit points, conditions, rests, spell slots, leveling, and initiative.
  Agents look up spells, monsters, items, feats and rules text from SRD 5.2.1
  instead of guessing.
* **Real characters.** A generator builds mechanically correct 2024
  characters (species, background, origin feat, class, equipment, weapon
  mastery, spells), plus NPCs mapped to real stat blocks.
* **Campaign generation.** Give the worldbuilder a sentence or a page and it
  writes the world, a three-act arc, a session 1 plan, secrets and an NPC
  roster. Give it nothing and it invents one.
* **Quick start.** A library of sixteen ready-made characters and four
  campaigns.
* **Memory that survives.** Campaigns are directories of plain files: sheets,
  soul files, journals, DM notes, secrets, transcript. Seats keep their own
  conversation across turns and sessions; if the server dies, the next open
  resumes where it stopped.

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

Setting up a campaign is the expensive part: building the world, writing
each character's backstory, and spawning the seats cost about a dollar of
estimated API usage in testing. After that, a beat of play (the DM narrates,
every agent player acts) ran five to thirty cents, because each seat's
conversation is cached and only the new words are paid for at full price.
Costs drift up as a session grows until the SDK compacts the context.

The cost shown in the interface is the SDK's running estimate for the
session. If you are using your Claude Code login rather than an API key, it
counts against your plan's usage and is not billed separately.

Models are per campaign in `campaigns/<slug>/campaign.json` under
`models` (`coordinator`, `dm`, `player`, `scribe`). Values are Agent SDK
model aliases such as `opus`, `sonnet`, `haiku`, or full model ids. A
character sheet's `model` field overrides the player default for that seat.
Using `sonnet` for the DM roughly halves the cost of a beat.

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
