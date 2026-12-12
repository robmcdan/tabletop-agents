import { z } from "zod";

export const Mode = z.enum(["agent-dm", "human-dm"]);
export type Mode = z.infer<typeof Mode>;

export const Campaign = z.object({
  slug: z.string(),
  name: z.string(),
  mode: Mode,
  /** The human's own character when mode is agent-dm */
  humanCharacterId: z.string().optional(),
  /** The human's campaign idea, if any; the worldbuilder builds from it */
  premise: z.string().default(""),
  /** True once world.md and the DM notes exist (library import or worldbuilder run) */
  worldReady: z.boolean().default(false),
  /** Library campaign this was started from, if any */
  librarySlug: z.string().optional(),
  models: z.object({
    coordinator: z.string().default("opus"),
    dm: z.string().default("opus"),
    player: z.string().default("sonnet"),
    scribe: z.string().default("sonnet"),
  }).default({ coordinator: "opus", dm: "opus", player: "sonnet", scribe: "sonnet" }),
  createdAt: z.string(),
});
export type Campaign = z.infer<typeof Campaign>;

export const InitiativeEntry = z.object({
  id: z.string(),
  name: z.string(),
  initiative: z.number(),
  /** "pc" for characters, "npc" for monsters and NPCs run by the DM */
  kind: z.enum(["pc", "npc"]),
  hp: z.number().int().optional(),
  maxHp: z.number().int().optional(),
  notes: z.string().optional(),
});

export const CampaignState = z.object({
  sessionNumber: z.number().int().min(1).default(1),
  scene: z.string().default(""),
  location: z.string().default(""),
  inGameTime: z.string().default(""),
  inCombat: z.boolean().default(false),
  round: z.number().int().default(0),
  initiative: z.array(InitiativeEntry).default([]),
  activeIndex: z.number().int().default(0),
  /** Seat that went first in the last beat, so rotation can continue from it */
  lastFirstSeat: z.string().optional(),
  /** Agent SDK subagent ids keyed by seat ("dm" or character id) */
  agentIds: z.record(z.string(), z.string()).default({}),
  coordinatorSessionId: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type CampaignState = z.infer<typeof CampaignState>;
