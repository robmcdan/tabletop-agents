import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer, type RunningServer } from "../src/server/index.js";
import { createMockEngine } from "../src/engine/mock.js";
import { createMockCampaignApi } from "../src/server/mock-api.js";
import type { GameEvent } from "../src/engine/types.js";

let server: RunningServer;

beforeAll(async () => {
  server = await startServer({
    port: 0,
    host: "127.0.0.1",
    createEngine: async (slug) => createMockEngine(slug),
    campaigns: createMockCampaignApi(),
    log: false,
  });
});

afterAll(async () => {
  await server.close();
});

describe("http", () => {
  it("serves the index page", async () => {
    const res = await fetch(server.url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("Tabletop Agents");
  });

  it("serves static assets with the right content types", async () => {
    const js = await fetch(server.url + "app.js");
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("text/javascript");
    const css = await fetch(server.url + "style.css");
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
  });

  it("refuses directory traversal", async () => {
    const res = await fetch(server.url + "..%2F..%2Fpackage.json");
    expect([400, 403, 404]).toContain(res.status);
    const res2 = await fetch(server.url + "../package.json");
    expect([400, 403, 404]).toContain(res2.status);
  });

  it("GET /api/config returns JSON", async () => {
    const res = await fetch(server.url + "api/config");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.hasApiKey).toBe("boolean");
    expect(typeof body.hasClaudeLogin).toBe("boolean");
    expect(body).not.toHaveProperty("anthropicApiKey");
  });

  it("GET /api/campaigns returns an array", async () => {
    const res = await fetch(server.url + "api/campaigns");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body[0]).toMatchObject({ slug: "mock", mode: "agent-dm" });
  });

  it("GET /api/library returns campaigns and characters", async () => {
    const body = await (await fetch(server.url + "api/library")).json();
    expect(Array.isArray(body.campaigns)).toBe(true);
    expect(Array.isArray(body.characters)).toBe(true);
  });

  it("POST /api/campaigns validates and creates", async () => {
    const bad = await fetch(server.url + "api/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "x", mode: "nope", partySize: 3 }),
    });
    expect(bad.status).toBe(400);
    const good = await fetch(server.url + "api/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Test Run", mode: "agent-dm", prompt: "p", partySize: 2, libraryParty: true }),
    });
    expect(good.status).toBe(201);
    const { slug } = await good.json();
    expect(slug).toBe("test-run");
    const chars = await (await fetch(server.url + `api/campaigns/${slug}/characters`)).json();
    expect(Array.isArray(chars)).toBe(true);
    expect(chars.length).toBe(3); // 2 agents + the human
    const world = await (await fetch(server.url + `api/campaigns/${slug}/world`)).json();
    expect(typeof world.text).toBe("string");
  });

  it("404s unknown api routes", async () => {
    const res = await fetch(server.url + "api/nothing");
    expect(res.status).toBe(404);
  });
});

describe("websocket", () => {
  it("sends ready, then lines and turn_end after a say", async () => {
    const ws = new WebSocket(server.url.replace(/^http/, "ws") + "ws?campaign=mock");
    const events: GameEvent[] = [];
    const waitFor = (pred: (e: GameEvent) => boolean, timeoutMs = 10_000): Promise<GameEvent> =>
      new Promise((resolve, reject) => {
        const existing = events.find(pred);
        if (existing) return resolve(existing);
        const timer = setTimeout(() => reject(new Error("timeout waiting for event")), timeoutMs);
        const onMsg = (e: MessageEvent) => {
          const ev = JSON.parse(String(e.data)) as GameEvent;
          if (pred(ev)) {
            clearTimeout(timer);
            ws.removeEventListener("message", onMsg);
            resolve(ev);
          }
        };
        ws.addEventListener("message", onMsg);
      });
    ws.addEventListener("message", (e) => events.push(JSON.parse(String(e.data)) as GameEvent));
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", () => reject(new Error("ws error")));
    });

    const ready = await waitFor((e) => e.type === "ready");
    expect(ready.type).toBe("ready");
    if (ready.type !== "ready") throw new Error("unreachable");
    const ids = ready.snapshot.roster.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["coordinator", "dm", "steve", "mara", "thorn", "human"]));
    expect(ready.snapshot.sheets.length).toBeGreaterThan(0);
    // Seeded history so a reload shows a conversation.
    expect(ready.snapshot.lines.length).toBeGreaterThanOrEqual(8);
    expect(ready.snapshot.lines[0]).toMatchObject({ speaker: "table", private: false });
    expect(ready.snapshot.lines.some((l) => l.speaker === "dm")).toBe(true);
    expect(ready.snapshot.lines.some((l) => l.speaker === "human")).toBe(true);
    // An NPC the DM voices: still the DM's seat, flagged so the table labels it "NPC (name)".
    expect(ready.snapshot.lines.some((l) => l.speaker === "dm" && l.npc === true && l.speakerName !== "Dungeon Master")).toBe(true);
    expect(ready.snapshot.lines.every((l) => typeof l.speakerName === "string" && typeof l.ts === "number")).toBe(true);

    ws.send("this is not json");
    const err = await waitFor((e) => e.type === "error");
    expect(err.type).toBe("error");

    // A public say: the human's own line comes back from the engine, then the coordinator streams and the script is split into lines.
    ws.send(JSON.stringify({ type: "say", text: "I look around the bridge." }));
    const mine = await waitFor((e) => e.type === "line" && e.line.speaker === "human");
    if (mine.type === "line") expect(mine.line).toMatchObject({ text: "I look around the bridge.", private: false });
    const dmLine = await waitFor((e) => e.type === "line" && e.line.speaker === "dm" && !e.line.private);
    expect(dmLine.type).toBe("line");
    const end = await waitFor((e) => e.type === "turn_end");
    expect(end.type).toBe("turn_end");
    if (end.type === "turn_end") expect(end.costUsd).toBeGreaterThan(0);
    const turnLines = events.filter((e): e is Extract<GameEvent, { type: "line" }> => e.type === "line").map((e) => e.line);
    const order = turnLines.map((l) => l.speaker);
    expect(order).toEqual(["human", "table", "dm", "steve", "mara", "thorn"]);
    expect(turnLines.every((l) => !l.private)).toBe(true);
    expect(events.some((e) => e.type === "stream" && e.from === "coordinator")).toBe(true);
    expect(events.some((e) => e.type === "message" && e.from === "dm")).toBe(true);
    expect(events.some((e) => e.type === "status" && e.from === "dm" && e.state === "tool")).toBe(true);
    expect(events.some((e) => e.type === "sheet")).toBe(true);
    expect(events.some((e) => e.type === "state")).toBe(true);

    // A reload replays the turn's lines in the snapshot.
    const readyCount = events.filter((e) => e.type === "ready").length;
    ws.send(JSON.stringify({ type: "refresh" }));
    const again = await waitFor((e) => e.type === "ready" && events.filter((x) => x.type === "ready").length > readyCount);
    expect(again.type).toBe("ready");
    const latest = events.filter((e): e is Extract<GameEvent, { type: "ready" }> => e.type === "ready").pop()!;
    expect(latest.snapshot.lines.length).toBe(ready.snapshot.lines.length + 6);
    ws.close();
  }, 20_000);

  it("a say with `to` yields a private line each way and nothing on the table", async () => {
    const ws = new WebSocket(server.url.replace(/^http/, "ws") + "ws?campaign=mock-private");
    const events: GameEvent[] = [];
    ws.addEventListener("message", (e) => events.push(JSON.parse(String(e.data)) as GameEvent));
    const waitFor = (pred: (e: GameEvent) => boolean, timeoutMs = 10_000): Promise<GameEvent> =>
      new Promise((resolve, reject) => {
        const existing = events.find(pred);
        if (existing) return resolve(existing);
        const timer = setTimeout(() => reject(new Error("timeout waiting for event")), timeoutMs);
        const onMsg = (e: MessageEvent) => {
          const ev = JSON.parse(String(e.data)) as GameEvent;
          if (pred(ev)) {
            clearTimeout(timer);
            ws.removeEventListener("message", onMsg);
            resolve(ev);
          }
        };
        ws.addEventListener("message", onMsg);
      });
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => resolve());
      ws.addEventListener("error", () => reject(new Error("ws error")));
    });
    await waitFor((e) => e.type === "ready");

    ws.send(JSON.stringify({ type: "say", text: "Do you trust Steve?", to: "mara" }));
    await waitFor((e) => e.type === "turn_end");
    const lines = events.filter((e): e is Extract<GameEvent, { type: "line" }> => e.type === "line").map((e) => e.line);
    expect(lines.length).toBe(2);
    expect(lines[0]).toMatchObject({ speaker: "human", private: true, to: "mara", text: "Do you trust Steve?" });
    expect(lines[1]).toMatchObject({ speaker: "mara", speakerName: "Mara", private: true, to: "human" });
    expect(events.some((e) => e.type === "status" && e.from === "mara" && e.state === "thinking")).toBe(true);

    // An inline @dm prefix is a private note too, with the prefix stripped.
    events.length = 0;
    ws.send(JSON.stringify({ type: "say", text: "@dm what do I know about the lantern?" }));
    await waitFor((e) => e.type === "turn_end");
    const noteLines = events.filter((e): e is Extract<GameEvent, { type: "line" }> => e.type === "line").map((e) => e.line);
    expect(noteLines.map((l) => l.speaker)).toEqual(["human", "dm"]);
    expect(noteLines[0]).toMatchObject({ private: true, to: "dm", text: "what do I know about the lantern?" });
    expect(noteLines[1]).toMatchObject({ private: true, to: "human" });
    ws.close();
  }, 20_000);
});
