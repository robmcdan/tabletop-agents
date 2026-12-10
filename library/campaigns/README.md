# Campaigns

Four level 1 starting campaigns, each sized for a first session of one to two hours and six to ten sessions in all. They share the same loose region as the pregenerated characters (the Marches, Greywater, Ashford, Saltquay, the Sedgemoor), so hooks in one can point at another, but each stands alone.

| Name | Tone | Blurb |
|---|---|---|
| [Under Brackenford](under-brackenford/) | Uneasy frontier mystery | A frontier mining town is digging a new shaft, and whatever it broke into is sending things up at night. |
| [The Ashford Seal](the-ashford-seal/) | Light, brisk city intrigue | The city's Great Seal has gone missing nine days before the guild election, and everyone who could have taken it is lying about something smaller. |
| [The Salt Road](the-salt-road/) | Weathered road story | Escort a widow, a wagon, and a sealed coffin two hundred miles across the Marches to a town that may not want what is in the box. |
| [Ravenmere House](ravenmere-house/) | Grim, slow dread | A drowned manor on a fen island has been quiet for sixty years, and the family that owns it has just sent a party to find out why the quiet stopped. |

## What each directory holds

| File | Who reads it | Contents |
|---|---|---|
| `campaign.json` | the app | slug, name, blurb, starting level, tone, and the one-paragraph pitch as a human might have typed it |
| `world.md` | everyone at the table | region, tone, central tension, places, factions, and what everyone knows |
| `notes.md` | DM only | the truth, a three-act arc, a Session 1 plan with a read-aloud opening and three scenes with skill checks and DCs, hooks, two prepared encounters, and loose threads |
| `secrets.md` | DM only | the twists, the villain's plan, and who is lying about what |
| `npcs.md` | DM only | eight to ten NPCs with a want, a voice line, an attitude, and an SRD stat block reference |

When a campaign is started from one of these, `world.md` is copied to `campaigns/<slug>/world.md` and the three DM files are copied under `campaigns/<slug>/dm/`.

## Monster references

Encounters and NPC stat blocks name SRD 5.2.1 monsters by display name and index, for example `Goblin Boss (goblin-boss)` or `Warrior Veteran (warrior-veteran)`. Every index used here exists in `data/srd/2024/monsters.json`. Note that the 2024 SRD uses `tough` (not Thug), `warrior-veteran` (not Veteran), and `priest-acolyte` (not Acolyte).
