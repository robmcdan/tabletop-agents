# Playing

## Starting a campaign

Open the app and pick **New campaign**.

* **Mode.** "I'll be a player" gives you an agent DM and a party of agents
  plus your own character. "I'll be the DM" gives you a party of agents and
  you narrate.
* **Campaign idea.** Optional. Anything from "a cursed lighthouse" to a page
  of notes. The worldbuilder agent turns it into a world, an arc, a first
  session plan, secrets and NPCs. Leave it blank and it invents one.
* **Quick start.** Pick a ready-made campaign and ready-made characters from
  the library instead.
* **Your character.** Pick species, class and background, or let the
  generator choose, or take one from the library. Add wishes in plain words
  ("a nervous archer who talks too much"). The scribe agent writes the rest.

The first start of a new campaign takes a few minutes while the worldbuilder
and scribe work. You can watch them in their panes.

## The table

Each seat has a pane: the Table (what the coordinator relays, in script form),
the DM, and each player. The sidebar shows character sheets and the world.

The composer at the bottom sends your words. By default the whole table hears
you. Pick seats to speak to one or several. You can also type `@dm` or
`@steve` at the start of a line.

* As a player: declare what your character does. The DM asks for rolls; you
  roll by saying so ("Stealth check: 17") or ask the DM to roll for you.
* As the DM: narrate. The coordinator sends your narration to the players
  who would hear it and returns their actions as a script. A note to one
  player (`@mara you notice the guard is drunk`) is private, and her reply
  comes back privately.

**Stop** interrupts the current turn.

## Sessions and memory

Everything is in `campaigns/<slug>/`:

```
campaign.json      settings
state.json         scene, location, time, initiative, agent ids
world.md           what everyone knows about the setting
characters/*.json  character sheets
journals/*.md      each character's private memory
dm/notes.md        DM prep and running notes
dm/secrets.md      hidden plot facts
dm/npcs.md         NPC roster
log/session-NN.md  transcript
```

Say "let's stop here" and the coordinator has the DM write notes and each
player write a journal entry. Next time you open the campaign the
coordinator recaps and continues. Seats keep their own conversation; if one
has to be recreated it reads its journal and the transcript first.

## Rules

The game uses the 2024 rules as published in SRD 5.2.1. Agents roll with a
dice tool, never by making numbers up, and look up spells, monsters, items and
rules text rather than relying on memory. The DM's rulings are final, as at
any table.
