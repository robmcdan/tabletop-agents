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
  it("sends ready, then message and turn_end after a say", async () => {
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

    ws.send("this is not json");
    const err = await waitFor((e) => e.type === "error");
    expect(err.type).toBe("error");

    ws.send(JSON.stringify({ type: "say", text: "I look around the bridge." }));
    const msg = await waitFor((e) => e.type === "message" && e.from === "dm" && e.kind === "text");
    expect(msg.type).toBe("message");
    const end = await waitFor((e) => e.type === "turn_end");
    expect(end.type).toBe("turn_end");
    if (end.type === "turn_end") expect(end.costUsd).toBeGreaterThan(0);
    expect(events.some((e) => e.type === "stream")).toBe(true);
    expect(events.some((e) => e.type === "sheet")).toBe(true);

    ws.send(JSON.stringify({ type: "refresh" }));
    const again = await waitFor((e) => e.type === "ready" && e !== ready);
    expect(again.type).toBe("ready");
    ws.close();
  }, 20_000);
});
