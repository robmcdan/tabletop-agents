/**
 * A fake GameEngine for developing the web UI without spending tokens.
 * Speaks the same protocol as the real engine: on every `send` the seats
 * "work" (status + raw message events), the coordinator streams its script,
 * and the script is emitted as `line` events, one per utterance. A `say`
 * addressed to one seat yields a private line each way instead.
 */
import type { CharacterSheet, CharacterSheetInput } from "../rules/schema.js";
import { parseCharacterSheet } from "../rules/schema.js";
import { derive } from "../rules/derive.js";
import type { Campaign, CampaignState } from "../campaign/types.js";
import type { ClientCommand, GameEngine, GameEvent, LogLine, RosterEntry, Seat, Snapshot, TableLine } from "./types.js";

export const MOCK_SEAT_IDS = {
  coordinator: "coordinator",
  dm: "dm",
  human: "human",
  players: ["steve", "mara", "thorn"],
} as const;

function sheet(input: CharacterSheetInput): CharacterSheet {
  return parseCharacterSheet(input);
}

export function mockSheets(): CharacterSheet[] {
  return [
    sheet({
      id: "steve",
      name: "Steve",
      controller: "agent",
      model: "sonnet",
      species: "halfling",
      lineage: "lightfoot",
      size: "small",
      speed: 25,
      background: "criminal",
      alignment: "chaotic good",
      classes: [{ class: "rogue", level: 3, subclass: "thief" }],
      xp: 900,
      abilities: { str: 8, dex: 17, con: 14, int: 12, wis: 13, cha: 14 },
      proficiencies: {
        saves: ["dex", "int"],
        skills: ["stealth", "sleight_of_hand", "acrobatics", "deception", "perception", "investigation"],
        expertise: ["stealth", "sleight_of_hand"],
        armor: ["light"],
        weapons: ["simple", "martial-finesse", "martial-light"],
        tools: ["thieves-tools", "playing-cards"],
        languages: ["common", "halfling", "thieves-cant"],
      },
      weaponMasteries: ["dagger", "shortsword"],
      hp: { max: 24, current: 24, temp: 0 },
      hitDice: [{ die: 8, total: 3, used: 0 }],
      features: [
        { name: "Sneak Attack", source: "class", description: "Once per turn, deal an extra 2d6 damage to one creature you hit with a Finesse or Ranged weapon if you have Advantage or an ally is within 5 feet of the target." },
        { name: "Cunning Action", source: "class", description: "Bonus Action: Dash, Disengage, or Hide." },
        { name: "Fast Hands", source: "subclass", description: "Use Cunning Action to make a Sleight of Hand check, use Thieves' Tools, or take the Utilize action." },
        { name: "Lucky", source: "species", description: "When you roll a 1 on a d20 Test, reroll the die; you must use the new roll." },
        { name: "Brave", source: "species", description: "Advantage on saving throws you make to avoid or end the Frightened condition." },
      ],
      feats: ["alert"],
      equipment: [
        { name: "Shortsword", srdIndex: "shortsword", equipped: true },
        { name: "Dagger", srdIndex: "dagger", quantity: 2, equipped: true },
        { name: "Leather Armor", srdIndex: "leather-armor", equipped: true },
        { name: "Thieves' Tools", srdIndex: "thieves-tools" },
        { name: "Crowbar", srdIndex: "crowbar" },
        { name: "Burglar's Pack", srdIndex: "burglars-pack" },
      ],
      coins: { cp: 12, sp: 30, ep: 0, gp: 18, pp: 0 },
      personality: {
        traits: ["Always has a plan for when things go wrong.", "Picks locks when nervous."],
        ideals: ["Freedom: chains are meant to be broken."],
        bonds: ["Owes a debt to the Shadowfoot crew in Waterdeep."],
        flaws: ["Can't resist a shiny thing."],
        appearance: "Three feet of curly hair and quick fingers, with a grin that says he already pocketed something.",
        backstory: "Grew up on the docks lifting purses, until a job went sideways and he fled inland with the loot and a grudge.",
        secrets: ["Still carries the signet ring from the job that went wrong."],
        goals: ["Score big enough to buy out his debt."],
        voice: "Quick, cheerful, deflects with jokes. Calls everyone 'friend'.",
      },
    }),
    sheet({
      id: "mara",
      name: "Mara",
      controller: "agent",
      model: "sonnet",
      species: "human",
      background: "acolyte",
      alignment: "lawful good",
      classes: [{ class: "cleric", level: 3, subclass: "life-domain" }],
      xp: 900,
      abilities: { str: 14, dex: 10, con: 14, int: 11, wis: 17, cha: 13 },
      proficiencies: {
        saves: ["wis", "cha"],
        skills: ["medicine", "religion", "insight", "persuasion"],
        armor: ["light", "medium", "heavy", "shields"],
        weapons: ["simple"],
        tools: ["calligraphers-supplies"],
        languages: ["common", "celestial"],
      },
      hp: { max: 27, current: 27, temp: 0 },
      hitDice: [{ die: 8, total: 3, used: 0 }],
      features: [
        { name: "Channel Divinity", source: "class", description: "Divine Spark or Turn Undead.", uses: { max: 2, used: 0, recharge: "short_rest" } },
        { name: "Disciple of Life", source: "subclass", description: "Healing spells restore extra HP equal to 2 + the spell's level." },
        { name: "Preserve Life", source: "subclass", description: "Channel Divinity: restore 15 HP divided among creatures within 30 feet." },
        { name: "Resourceful", source: "species", description: "Gain Heroic Inspiration after each Long Rest." },
      ],
      feats: ["magic-initiate-cleric"],
      equipment: [
        { name: "Mace", srdIndex: "mace", equipped: true },
        { name: "Chain Mail", srdIndex: "chain-mail", equipped: true },
        { name: "Shield", srdIndex: "shield", equipped: true },
        { name: "Holy Symbol", srdIndex: "holy-symbol" },
        { name: "Priest's Pack", srdIndex: "priests-pack" },
      ],
      coins: { cp: 0, sp: 5, ep: 0, gp: 11, pp: 0 },
      spellcasting: {
        ability: "wis",
        cantrips: ["sacred-flame", "guidance", "thaumaturgy"],
        prepared: ["healing-word", "bless", "guiding-bolt", "spiritual-weapon", "aid"],
        alwaysPrepared: ["cure-wounds", "lesser-restoration"],
        slots: { "1": { max: 4, used: 1 }, "2": { max: 2, used: 0 } },
      },
      heroicInspiration: true,
      personality: {
        traits: ["Quotes scripture at the worst moments.", "Sleeps lightly, wakes early."],
        ideals: ["Charity: no one is beyond saving."],
        bonds: ["The temple orphanage that raised her."],
        flaws: ["Trusts a sincere face too easily."],
        appearance: "Broad-shouldered, close-cropped grey hair despite her thirty years, a dented shield painted with a sunrise.",
        backstory: "Raised by the Sun Mother's order; left when the temple's coffers started mattering more than its beds.",
        goals: ["Found a hospice that turns no one away."],
        voice: "Warm, steady, speaks plainly. Occasionally dry.",
      },
    }),
    sheet({
      id: "thorn",
      name: "Thorn",
      controller: "agent",
      model: "sonnet",
      species: "elf",
      lineage: "wood",
      speed: 35,
      background: "soldier",
      alignment: "neutral",
      classes: [{ class: "ranger", level: 3, subclass: "hunter" }],
      xp: 900,
      abilities: { str: 12, dex: 16, con: 13, int: 10, wis: 15, cha: 9 },
      proficiencies: {
        saves: ["str", "dex"],
        skills: ["survival", "perception", "athletics", "intimidation", "stealth"],
        armor: ["light", "medium", "shields"],
        weapons: ["simple", "martial"],
        tools: ["gaming-set"],
        languages: ["common", "elvish", "sylvan"],
      },
      weaponMasteries: ["longbow", "scimitar"],
      hp: { max: 28, current: 21, temp: 0 },
      hitDice: [{ die: 10, total: 3, used: 1 }],
      features: [
        { name: "Favored Enemy", source: "class", description: "Hunter's Mark always prepared; cast it 2 times per Long Rest without a slot.", uses: { max: 2, used: 1, recharge: "long_rest" } },
        { name: "Deft Explorer", source: "class", description: "Expertise in one skill; two extra languages." },
        { name: "Hunter's Prey: Colossus Slayer", source: "subclass", description: "Once per turn, deal an extra 1d8 to a creature below its HP max." },
        { name: "Darkvision", source: "species", description: "See in dim light within 60 feet as if bright light." },
        { name: "Fey Ancestry", source: "species", description: "Advantage on saves to avoid or end the Charmed condition." },
      ],
      feats: ["savage-attacker"],
      equipment: [
        { name: "Longbow", srdIndex: "longbow", equipped: true },
        { name: "Arrows", srdIndex: "arrow", quantity: 38 },
        { name: "Scimitar", srdIndex: "scimitar", equipped: true },
        { name: "Studded Leather Armor", srdIndex: "studded-leather-armor", equipped: true },
        { name: "Explorer's Pack", srdIndex: "explorers-pack" },
      ],
      coins: { cp: 4, sp: 12, ep: 0, gp: 7, pp: 0 },
      spellcasting: {
        ability: "wis",
        cantrips: [],
        prepared: ["cure-wounds", "ensnaring-strike", "goodberry"],
        alwaysPrepared: ["hunters-mark"],
        slots: { "1": { max: 3, used: 2 } },
      },
      personality: {
        traits: ["Speaks only when there is something to say.", "Counts exits on entering a room."],
        ideals: ["Responsibility: the squad comes first."],
        bonds: ["The ranger company that was wiped out at Ashford."],
        flaws: ["Assumes civilians will get in the way."],
        appearance: "Lean, weathered, hair tied back with a leather cord; a bow that has seen more weather than most roofs.",
        backstory: "Twenty years scouting for the border companies; the only survivor of a bad night at Ashford.",
        goals: ["Find out who sold out the Ashford company."],
        voice: "Terse. Clipped sentences. Dry humor when it lands.",
      },
    }),
    sheet({
      id: "human",
      name: "You",
      controller: "human",
      species: "dwarf",
      background: "sage",
      alignment: "neutral good",
      classes: [{ class: "wizard", level: 3, subclass: "evoker" }],
      xp: 900,
      abilities: { str: 10, dex: 12, con: 15, int: 17, wis: 12, cha: 10 },
      proficiencies: {
        saves: ["int", "wis"],
        skills: ["arcana", "history", "investigation", "insight"],
        armor: [],
        weapons: ["simple"],
        tools: ["masons-tools"],
        languages: ["common", "dwarvish", "draconic"],
      },
      hp: { max: 20, current: 20, temp: 0 },
      hitDice: [{ die: 6, total: 3, used: 0 }],
      features: [
        { name: "Arcane Recovery", source: "class", description: "Once per day on a Short Rest, recover spell slots totalling up to half your Wizard level (rounded up).", uses: { max: 1, used: 0, recharge: "long_rest" } },
        { name: "Sculpt Spells", source: "subclass", description: "Protect allies from your Evocation spells." },
        { name: "Dwarven Resilience", source: "species", description: "Resistance to Poison damage; Advantage on saves to avoid or end the Poisoned condition." },
        { name: "Stonecunning", source: "species", description: "Tremorsense 60 ft. while on stone, 10 min per Long Rest." },
      ],
      feats: ["magic-initiate-wizard"],
      equipment: [
        { name: "Quarterstaff", srdIndex: "quarterstaff", equipped: true },
        { name: "Spellbook", srdIndex: "spellbook" },
        { name: "Arcane Focus (orb)", srdIndex: "orb" },
        { name: "Scholar's Pack", srdIndex: "scholars-pack" },
      ],
      coins: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
      spellcasting: {
        ability: "int",
        cantrips: ["fire-bolt", "mage-hand", "light"],
        prepared: ["magic-missile", "shield", "burning-hands", "misty-step", "scorching-ray"],
        alwaysPrepared: [],
        slots: { "1": { max: 4, used: 0 }, "2": { max: 2, used: 0 } },
      },
      personality: {
        traits: ["Takes notes on everything."],
        ideals: ["Knowledge should be shared."],
        bonds: ["A half-burned library in the hills."],
        flaws: ["Overthinks when speed matters."],
        appearance: "Short, ink-stained fingers, a beard full of chalk dust.",
        backstory: "Apprenticed to a hedge wizard; wants to see the world the books describe.",
        goals: ["Restore the library."],
        voice: "",
      },
    }),
  ];
}

export function mockCampaign(slug: string): Campaign {
  return {
    slug,
    name: slug === "mock" ? "The Mock of the Thornwood" : slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    mode: "agent-dm",
    humanCharacterId: "human",
    premise: "A sleepy market town on the edge of the Thornwood has lost three caravans this month. The mayor is offering a reward; the forest is offering nothing but silence.",
    worldReady: true,
    models: { coordinator: "opus", dm: "opus", player: "sonnet", scribe: "sonnet" },
    createdAt: "2026-12-01T18:00:00.000Z",
  };
}

const DM_NARRATIONS = [
  "The rain has not let up since you left Bramblewick. Ahead, the road dips under a stone bridge, and on the far side a lantern swings from a post that nobody is holding.\n\n**Thorn**, you notice fresh wagon ruts leading *off* the road and into the trees. **Mara**, something about the lantern's light feels wrong: it is a little too green.\n\nWhat do you do?",
  "Steve slips forward, boots silent on the wet stones. The lantern hangs from a hook, and beneath it a bundle of oilcloth is tied to the post. Inside: a merchant's ledger, pages torn out, and a single goblin ear.\n\n- The ledger belongs to **Hadley & Sons**, the second caravan to vanish.\n- The ruts Thorn spotted are no more than a day old.\n\nThe rain picks up. Somewhere in the trees, a branch snaps.",
  "Rolling for the ambush... *Three goblins* burst from the undergrowth, shortbows drawn, while a fourth, larger shape hangs back under the trees.\n\n**Roll initiative.** Thorn takes an arrow in the shoulder before anyone can react: **7 piercing damage**.",
];

const PLAYER_LINES: Record<string, string[]> = {
  steve: [
    "I'll go first, friend. *Sneaks ahead along the bridge rail*, keeping low. Rolling Stealth... **23**. Nobody's seeing me unless they've got eyes in their boots.",
    "A goblin ear? Lovely. I'm pocketing the ledger. If there's a reward, we'll want the paperwork.",
    "Cunning Action: I'm *hiding* behind the bridge post and lining up a Sneak Attack on the nearest archer.",
  ],
  mara: [
    "I hold up a hand. \"Wait. That light is not a lantern flame.\" I cast **Guidance** on Steve before he goes. *Watches the tree line with my shield up.*",
    "That is somebody's son's ear. I say a short prayer and then suggest, firmly, that we follow the ruts before the rain washes them out.",
    "**Bless** on Steve, Thorn, and myself. \"Sun Mother, give them steady hands.\" Then I move to put my shield between Thorn and the archers.",
  ],
  thorn: [
    "I crouch by the ruts. Two wagons, heavy, one wheel wobbling. Hauled by something that doesn't shoe its feet. \"Not horses,\" I say. I nock an arrow and cover Steve.",
    "The branch snap came from the north-east, forty feet. I draw and hold. \"Company.\"",
    "I mark the big one in the trees with **Hunter's Mark** and loose at the nearest goblin. Rolling... **17** to hit, **11 damage** with Colossus Slayer.",
  ],
};

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Split text into chunks of a few words each for streaming. */
function chunks(text: string, size = 4): string[] {
  const words = text.split(/(\s+)/);
  const out: string[] = [];
  let buf = "";
  let n = 0;
  for (const w of words) {
    buf += w;
    if (/\S/.test(w)) n++;
    if (n >= size) {
      out.push(buf);
      buf = "";
      n = 0;
    }
  }
  if (buf) out.push(buf);
  return out;
}

/** An NPC the DM voices on some beats; emitted as its own `npc` line after the narration. */
const NPC_LINES: Array<{ name: string; text: string } | null> = [
  null,
  { name: "Pell Hadley", text: "A thin voice from under the bridge: \"Don't touch the lantern. Please. They watch it.\"" },
  { name: "Goblin chief", text: "\"Drop the ledger, little ones, and maybe you walk home.\"" },
];

const TABLE_NOTICES = [
  "The party presses on.",
  "A beat passes while the rain drums on the bridge.",
  "Combat begins.",
];

const PRIVATE_REPLIES: Record<string, string[]> = {
  dm: [
    "*(privately)* Noted. The lantern is an old smuggler's signal: green glass means the road is watched. Nobody else at the table knows that yet.",
    "*(privately)* Your Arcana tells you the glow is **faerie fire**, cast recently. Someone in those trees can cast spells.",
  ],
  steve: [
    "*(whispering)* Friend, if this goes sideways, the ledger's in my left boot. Don't tell Mara.",
    "*(whispering)* I saw you pocket that chalk. Not judging. Just saying I noticed.",
  ],
  mara: [
    "*(quietly)* I will keep an eye on Steve. He means well, but he does not always think. Thank you for telling me.",
    "*(quietly)* If you are hurt, say so. I would rather spend a slot than a friend.",
  ],
  thorn: [
    "\"Understood.\" *A short nod.* \"I'll watch the north side.\"",
    "\"Ashford was a trap too. Same green light. Keep that between us.\"",
  ],
};

const SEED_LINES: Array<Omit<TableLine, "ts">> = [
  { speaker: "table", speakerName: "Table", text: "Session 1 begins. The party is on the road east of Bramblewick.", private: false },
  {
    speaker: "dm",
    speakerName: "Dungeon Master",
    text: "You left Bramblewick at first light with **Mayor Hadley**'s bounty notice folded in Mara's pack and the rain already starting. The east road runs straight for two miles, then dips toward the Thornwood. Nobody has passed you going the other way.\n\nWhat do you do?",
    private: false,
  },
  { speaker: "dm", speakerName: "Orla Hadley", npc: true, kind: "reeve", text: "\"Three caravans, and not so much as a wheel found. Bring me a reason, and the two hundred gold is yours.\" *She does not sound hopeful.*", private: false },
  { speaker: "steve", speakerName: "Steve", text: "I walk point, friend. Anything shiny on the road is *evidence* and therefore mine.", private: false },
  { speaker: "mara", speakerName: "Mara", text: "I keep my shield on my arm and my eyes on the ditches. \"Three caravans do not just vanish.\"", private: false },
  { speaker: "thorn", speakerName: "Thorn", text: "I take the rear and watch the tree line. \"Spread out. Ten paces.\"", private: false },
  { speaker: "human", speakerName: "You", text: "I keep my spellbook dry under my cloak and look for any sign of the caravans' tracks.", private: false },
  {
    speaker: "dm",
    speakerName: "Dungeon Master",
    text: "The tracks are there, cut deep by heavy wagons, until the road reaches a stone bridge. There they simply stop.",
    private: false,
  },
];

export function createMockEngine(slug: string): GameEngine {
  const campaign = mockCampaign(slug);
  const sheets = mockSheets();
  const humanSeat: Seat = campaign.humanCharacterId ?? "human";
  const state: CampaignState = {
    sessionNumber: 1,
    scene: "The bridge on the Thornwood road",
    location: "Thornwood road, two miles east of Bramblewick",
    inGameTime: "Day 1, late afternoon, raining",
    inCombat: false,
    round: 0,
    initiative: [],
    activeIndex: 0,
    agentIds: {},
    updatedAt: new Date().toISOString(),
  };
  const roster: RosterEntry[] = [
    { id: "coordinator", name: "Table", role: "coordinator", controller: "agent" },
    { id: "dm", name: "Dungeon Master", role: "dm", controller: "agent" },
    { id: "worldbuilder", name: "Worldbuilder", role: "helper", controller: "agent" },
    { id: "scribe", name: "Scribe", role: "helper", controller: "agent" },
    ...sheets.map<RosterEntry>((s) => ({ id: s.id, name: s.name, role: "player", controller: s.controller })),
  ];
  const log: LogLine[] = [
    { from: "coordinator", text: "Session 1 begins. The party is on the road east of Bramblewick.", ts: Date.now() - 60_000 },
  ];
  const seedStart = Date.now() - 60_000;
  const lines: TableLine[] = SEED_LINES.map((l, i) => ({ ...l, ts: seedStart + i * 7_000 }));
  const listeners = new Set<(e: GameEvent) => void>();
  let turn = 0;
  let privateTurn = 0;
  let running = false;
  let aborted = false;
  let started = false;

  const seatName = (id: Seat): string => roster.find((r) => r.id === id)?.name ?? id;
  const humanName = (): string => sheets.find((s) => s.id === humanSeat)?.name ?? "You";

  /** Like the real engine, sheets sent to the browser carry a `derived` block. */
  const withDerived = (s: CharacterSheet): CharacterSheet => {
    try {
      return { ...s, derived: derive(s) } as CharacterSheet;
    } catch {
      return s;
    }
  };

  const emit = (e: GameEvent): void => {
    // The transcript holds spoken lines only; tool and system chatter is not replayed on reconnect.
    if (e.type === "message" && e.kind === "text") log.push({ from: e.from, text: e.text, ts: e.ts });
    if (e.type === "line") {
      lines.push(e.line);
      if (lines.length > 500) lines.splice(0, lines.length - 500);
    }
    for (const l of listeners) {
      try {
        l(e);
      } catch (err) {
        console.error("[mock] listener threw", err);
      }
    }
  };

  const line = (speaker: Seat, text: string, priv = false, to?: Seat): void => {
    const name = speaker === "table" ? "Table" : speaker === humanSeat ? humanName() : seatName(speaker);
    emit({ type: "line", line: { speaker, speakerName: name, text, ts: Date.now(), private: priv, to } });
  };
  const npcLine = (name: string, text: string): void => {
    emit({ type: "line", line: { speaker: "dm", speakerName: name, npc: true, kind: "NPC", text, ts: Date.now(), private: false } });
  };

  /** A seat answers the coordinator: status, a short pause, then its raw output as a `message`. */
  const work = async (from: Seat, text: string, kind: "text" | "tool" = "text"): Promise<void> => {
    emit({ type: "status", from, state: "thinking" });
    await delay(120 + Math.floor(Math.random() * 120));
    if (aborted) return;
    emit({ type: "message", from, text, ts: Date.now(), kind });
    emit({ type: "status", from, state: "idle" });
  };

  /** The coordinator writes its script: stream deltas, then the full text as a `message`. */
  const writeScript = async (text: string): Promise<void> => {
    emit({ type: "status", from: "coordinator", state: "thinking", detail: "writing the script" });
    for (const c of chunks(text)) {
      if (aborted) return;
      emit({ type: "stream", from: "coordinator", delta: c });
      await delay(25 + Math.floor(Math.random() * 30));
    }
    emit({ type: "message", from: "coordinator", text, ts: Date.now(), kind: "text" });
  };

  /** Resolve a target the browser or an `@name` prefix named to a seat id. */
  const resolveSeat = (name: string): Seat | undefined => {
    const n = name.trim().toLowerCase();
    if (!n || n === "table" || n === "coordinator" || n === "all") return undefined;
    if (n === "dm" || n === "gm") return "dm";
    for (const r of roster) {
      if (r.role !== "player" || r.id === humanSeat) continue;
      if (r.id.toLowerCase() === n || r.name.toLowerCase() === n || r.name.toLowerCase().split(/\s+/)[0] === n) return r.id;
    }
    return undefined;
  };

  const runTurn = async (cmd: Extract<ClientCommand, { type: "say" }>): Promise<void> => {
    running = true;
    aborted = false;
    try {
      // Addressing: an explicit `to`, or leading `@dm` / `@name` prefixes like the real coordinator honors.
      let body = cmd.text.trim();
      const toRaw = Array.isArray(cmd.to) ? cmd.to : cmd.to ? [cmd.to] : [];
      let targets = toRaw.map(resolveSeat).filter((t): t is Seat => Boolean(t));
      if (!toRaw.length) {
        const mentioned: Seat[] = [];
        let rest = body;
        for (;;) {
          const m = /^\s*@([a-z0-9][a-z0-9-]*)\b[:,]?\s*/i.exec(rest);
          if (!m) break;
          const id = resolveSeat(m[1]!);
          if (!id) break;
          mentioned.push(id);
          rest = rest.slice(m[0].length);
        }
        if (mentioned.length) {
          targets = mentioned;
          body = rest.trim() || body;
        }
      }
      targets = [...new Set(targets)];

      // The human's own words: raw echo for the log, then the line the table renders.
      const ts = Date.now();
      emit({ type: "message", from: "human", text: body, ts, kind: "text" });
      emit({ type: "line", line: { speaker: humanSeat, speakerName: humanName(), text: body, ts, private: targets.length > 0, to: targets[0] } });
      emit({ type: "status", from: "coordinator", state: "thinking", detail: "relaying" });
      await delay(150);
      if (aborted) return;

      if (targets.length) {
        // A note passed to one or more seats: each answers privately.
        const i = privateTurn % 2;
        privateTurn++;
        emit({ type: "message", from: "coordinator", text: `(passed privately to ${targets.map(seatName).join(", ")})`, ts: Date.now(), kind: "system" });
        for (const t of targets) {
          const reply = (PRIVATE_REPLIES[t] ?? PRIVATE_REPLIES.dm)![i]!;
          await work(t, reply);
          if (aborted) return;
          await writeScript(`(privately) **${seatName(t)}:** ${reply}`);
          if (aborted) return;
          line(t, reply, true, humanSeat);
        }
        return;
      }

      const i = turn % DM_NARRATIONS.length;
      turn++;

      // DM uses a tool, then narrates to the coordinator.
      emit({ type: "status", from: "dm", state: "thinking" });
      await delay(200);
      if (aborted) return;
      emit({ type: "status", from: "dm", state: "tool", detail: "roll_dice 1d20" });
      await delay(250);
      if (aborted) return;
      emit({ type: "message", from: "dm", text: `roll_dice(1d20) = ${7 + ((turn * 5) % 13)}`, ts: Date.now(), kind: "tool" });
      await work("dm", DM_NARRATIONS[i]!);
      if (aborted) return;

      // Players answer in parallel with staggered starts.
      await Promise.all(
        MOCK_SEAT_IDS.players.map(async (p, idx) => {
          await delay(idx * 100);
          if (aborted) return;
          await work(p, PLAYER_LINES[p]![i]!);
        }),
      );
      if (aborted) return;

      // The scribe files a journal note in the background.
      emit({ type: "status", from: "scribe", state: "tool", detail: "append_journal steve" });
      await delay(150);
      if (aborted) return;
      emit({ type: "message", from: "scribe", text: `Journal updated for Steve: ${PLAYER_LINES.steve![i]!.slice(0, 40)}...`, ts: Date.now(), kind: "tool" });
      emit({ type: "status", from: "scribe", state: "idle" });

      // The coordinator writes the script, then it is split into lines.
      const npc = NPC_LINES[i] ?? null;
      const script = [
        `**Table:** ${TABLE_NOTICES[i]!}`,
        `**DM:** ${DM_NARRATIONS[i]!}` + (npc ? `\n\n**${npc.name}:** ${npc.text}` : ""),
        ...MOCK_SEAT_IDS.players.map((p) => `**${seatName(p)}:** ${PLAYER_LINES[p]![i]!}`),
      ].join("\n\n");
      await writeScript(script);
      if (aborted) return;
      line("table", TABLE_NOTICES[i]!);
      line("dm", DM_NARRATIONS[i]!);
      if (npc) npcLine(npc.name, npc.text);
      for (const p of MOCK_SEAT_IDS.players) line(p, PLAYER_LINES[p]![i]!);

      // A sheet change: HP moves on someone.
      const victim = sheets.find((s) => s.id === (i === 2 ? "thorn" : "steve"))!;
      const dmg = i === 2 ? 7 : 2 + (turn % 3);
      victim.hp.current = Math.max(0, victim.hp.current - dmg);
      if (victim.hp.current < victim.hp.max / 3 && i !== 2) victim.hp.current = victim.hp.max; // keep the demo alive
      emit({ type: "sheet", sheet: withDerived(structuredClone(victim)) });
      if (i === 2) {
        state.inCombat = true;
        state.round = 1;
        state.initiative = [
          { id: "thorn", name: "Thorn", initiative: 18, kind: "pc", hp: victim.hp.current, maxHp: victim.hp.max },
          { id: "goblin-1", name: "Goblin archer", initiative: 15, kind: "npc", hp: 7, maxHp: 7 },
          { id: "steve", name: "Steve", initiative: 14, kind: "pc" },
          { id: "mara", name: "Mara", initiative: 9, kind: "pc" },
          { id: "human", name: "You", initiative: 8, kind: "pc" },
        ];
      } else {
        state.inCombat = false;
        state.round = 0;
        state.initiative = [];
      }
      state.updatedAt = new Date().toISOString();
      emit({ type: "state", state: structuredClone(state) });
    } finally {
      for (const s of ["coordinator", "dm", "scribe", ...MOCK_SEAT_IDS.players]) emit({ type: "status", from: s, state: "idle" });
      emit({ type: "turn_end", costUsd: 0.0123 * (turn + privateTurn + 1) + (aborted ? 0.004 : 0) });
      running = false;
    }
  };

  return {
    async start() {
      started = true;
    },
    async stop() {
      aborted = true;
      started = false;
      listeners.clear();
    },
    send(cmd) {
      if (!started) void this.start();
      if (running) {
        emit({ type: "error", message: "The table is still resolving the last turn; wait or press Stop." });
        return;
      }
      void runTurn(cmd).catch((err) => emit({ type: "error", message: String(err) }));
    },
    async interrupt() {
      if (running) {
        aborted = true;
        emit({ type: "message", from: "coordinator", text: "Interrupted.", ts: Date.now(), kind: "system" });
      }
    },
    snapshot(): Snapshot {
      return structuredClone({ campaign, state, roster, sheets: sheets.map(withDerived), log, lines });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
