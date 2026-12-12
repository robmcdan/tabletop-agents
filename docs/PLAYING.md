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
and scribe work. Their progress shows in the dotted waiting rows under the
transcript.

## The table

The Table is the game: one transcript with a line per utterance (`DM:`,
`Ada Marsh (widow):`, each player, you). Dotted rows at the bottom show who is being
waited on. The sidebar has three tabs: private chats with the DM and each
agent player, character sheets, and the world.

There are three kinds of message:

* **The Table**, from the box under the transcript, is always your character
  at the table, in the scene. The World tab in the sidebar is what your
  character already knows about the setting; the agents have read it, so
  read it once too. It opens by itself the first time you open a campaign. Everyone present hears it, the DM and NPCs
  respond to it, and it goes in the transcript.
* **The DM's private chat**, in the Chats tab on the right, is out of
  character: how does this weapon work, what can I see from here, remind me
  who that was, a rules question. The DM answers there and nothing from it
  happens in the scene.
* **A player's private chat**, also in the Chats tab, is a private word with
  that character, in character.

Each private chat is a collapsible panel with its own box. Panels start
collapsed and show an unread count; clicking a speaker's name in the
transcript opens their panel. Each panel can also show the seat's raw agent
output, off by default. Ctrl/Cmd+K focuses the table box.

The transcript never scrolls on its own while you read. New lines below
show as a caret pill with a count; click it to jump down.

Each seat's words appear in the transcript as soon as that seat finishes;
the coordinator's script is the record on disk, and its copies of lines
already shown are dropped. If a line seems to be missing, the coordinator's
copy follows; identical long lines repeated within a beat are collapsed.

* As a player: say what you do and what you say, the way you would at a
  table. Actions in first person, speech in quotes: `I shake my head.
  "No. I don't buy it."` The agent players write the same way. The DM asks
  for rolls; you roll by saying so ("Stealth check: 17") or ask the DM to
  roll for you.
* As the DM: narrate. The coordinator sends your narration to the players
  who would hear it and returns their actions as a script. Put a creature's
  speech after its bold name, `**Old Harl (innkeeper):** "Not for sale."`,
  and it shows as its own speaker. A note to one player ("you notice the
  guard is drunk") goes through that player's panel in Chats, and her reply
  comes back there.

**Stop** interrupts the current turn.

Typing `/respawn dm`, `/respawn <character id or name>`, or `/respawn all`
in the table box forgets that seat's agent so it is spawned fresh with the
current prompts. A player catches up from its soul file, sheet, journal, and
the transcript; the DM from the campaign state and transcript, and it reads
its notes on request. An unknown name is reported, not an error.

`/pause` freezes the table until `/resume`. Otherwise the game does not wait
for you inside a beat: the agent players act, the DM narrates the result,
and then the table idles until you speak, so nothing runs while you are
away. In combat the order stops at your turn.

## Sessions and memory

Everything is in `campaigns/<slug>/`:

```
campaign.json      settings
state.json         scene, location, time, initiative, agent ids
world.md           what everyone knows about the setting
characters/*.json  character sheets
characters/*.soul.md who each character is, in their own words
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
