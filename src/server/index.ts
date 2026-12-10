/**
 * HTTP + WebSocket server. Serves web/ statically, exposes a few JSON
 * endpoints for config and campaign management, and bridges GameEvents
 * between one GameEngine per campaign and every browser tab watching it.
 */
import http from "node:http";
import { promises as fs } from "node:fs";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import type { ClientCommand, GameEngine, GameEvent } from "../engine/types.js";
import { hasClaudeCodeLogin, loadConfig, resolveApiKey, saveConfig } from "../config.js";
import type { CampaignApi, CreateCampaignInput } from "./api.js";
import { Mode } from "../campaign/types.js";

export type { CampaignApi, CampaignSummary, CreateCampaignInput, HumanCharacterInput, Library, LibraryCampaign, LibraryCharacter } from "./api.js";

export interface ServerOptions {
  port: number;
  host?: string;
  createEngine: (slug: string) => Promise<GameEngine>;
  campaigns: CampaignApi;
  /** Directory holding index.html / app.js / style.css. Defaults to <project>/web. */
  webDir?: string;
  /** Set false to silence stdout logging (tests). */
  log?: boolean;
}

export interface RunningServer {
  host: string;
  port: number;
  url: string;
  server: http.Server;
  close(): Promise<void>;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/** Walk up from this module until a directory containing web/index.html is found. */
export function defaultWebDir(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, "web");
    if (existsSync(path.join(candidate, "index.html"))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(process.cwd(), "web");
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
  });
  res.end(text);
}

async function readJsonBody(req: http.IncomingMessage, limit = 256 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > limit) throw new HttpError(413, "request body too large");
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid JSON body");
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Campaign slugs name directories under campaigns/, so never let a path separator or dot-segment through. */
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug) && slug !== "." && slug !== "..";
}

/** Longest single `say` the server will relay, in characters. */
const MAX_SAY_CHARS = 20_000;

function parseUrl(raw: string | undefined, host: string): URL | undefined {
  try {
    return new URL(raw ?? "/", `http://${host}`);
  } catch {
    return undefined;
  }
}

function optionalString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

function parseCreateInput(raw: unknown): CreateCampaignInput {
  if (!isRecord(raw)) throw new HttpError(400, "body must be an object");
  const name = optionalString(raw.name);
  if (!name) throw new HttpError(400, "name is required");
  const mode = Mode.safeParse(raw.mode);
  if (!mode.success) throw new HttpError(400, "mode must be agent-dm or human-dm");
  const partySizeRaw = typeof raw.partySize === "string" ? Number(raw.partySize) : raw.partySize;
  const partySize = typeof partySizeRaw === "number" && Number.isInteger(partySizeRaw) ? partySizeRaw : NaN;
  if (!(partySize >= 1 && partySize <= 5)) throw new HttpError(400, "partySize must be an integer from 1 to 5");
  const input: CreateCampaignInput = { name, mode: mode.data, partySize };
  // Accept legacy "premise" as an alias for "prompt".
  const prompt = optionalString(raw.prompt) ?? optionalString(raw.premise);
  if (prompt) input.prompt = prompt;
  if (raw.level !== undefined && raw.level !== null && raw.level !== "") {
    const level = typeof raw.level === "string" ? Number(raw.level) : raw.level;
    if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 20) {
      throw new HttpError(400, "level must be an integer from 1 to 20");
    }
    input.level = level;
  }
  const libraryCampaign = optionalString(raw.libraryCampaign);
  if (libraryCampaign) input.libraryCampaign = libraryCampaign;
  const libraryCharacter = optionalString(raw.libraryCharacter);
  if (libraryCharacter) input.libraryCharacter = libraryCharacter;
  if (raw.libraryParty === true) input.libraryParty = true;
  if (isRecord(raw.humanCharacter)) {
    const hc = raw.humanCharacter;
    input.humanCharacter = {
      name: optionalString(hc.name),
      species: optionalString(hc.species),
      class: optionalString(hc.class),
      background: optionalString(hc.background),
      wishes: optionalString(hc.wishes),
    };
  }
  if (isRecord(raw.models)) {
    const m = raw.models;
    const models: NonNullable<CreateCampaignInput["models"]> = {};
    for (const k of ["coordinator", "dm", "player", "scribe"] as const) {
      const v = optionalString(m[k]);
      if (v) models[k] = v;
    }
    if (Object.keys(models).length) input.models = models;
  }
  return input;
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const host = opts.host ?? "127.0.0.1";
  const webDir = path.resolve(opts.webDir ?? defaultWebDir());
  const logOn = opts.log ?? true;
  const log = (...args: unknown[]): void => {
    if (logOn) console.log("[server]", ...args);
  };

  // One engine per campaign, shared by every socket watching that campaign.
  const engines = new Map<string, Promise<GameEngine>>();
  const sockets = new Map<string, Set<WebSocket>>();

  const broadcast = (slug: string, event: GameEvent): void => {
    const set = sockets.get(slug);
    if (!set) return;
    const text = JSON.stringify(event);
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) ws.send(text);
    }
  };

  const getEngine = (slug: string): Promise<GameEngine> => {
    let p = engines.get(slug);
    if (!p) {
      log(`creating engine for campaign "${slug}"`);
      p = (async () => {
        const engine = await opts.createEngine(slug);
        engine.subscribe((event) => broadcast(slug, event));
        await engine.start();
        return engine;
      })();
      p.catch(() => engines.delete(slug));
      engines.set(slug, p);
    }
    return p;
  };

  // ---------------------------------------------------------------- static

  const serveStatic = async (req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<void> => {
    if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "method not allowed");
    let rel: string;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      throw new HttpError(400, "bad path");
    }
    if (rel === "/" || rel === "") rel = "/index.html";
    // Normalize and refuse anything that escapes webDir.
    const normalized = path.posix.normalize(rel);
    if (normalized.includes("\0") || normalized.split("/").some((seg) => seg === "..")) {
      throw new HttpError(400, "bad path");
    }
    const file = path.resolve(webDir, "." + normalized);
    if (file !== webDir && !file.startsWith(webDir + path.sep)) throw new HttpError(403, "forbidden");
    let stat;
    try {
      stat = await fs.stat(file);
    } catch {
      throw new HttpError(404, "not found");
    }
    if (!stat.isFile()) throw new HttpError(404, "not found");
    const ext = path.extname(file).toLowerCase();
    const type = CONTENT_TYPES[ext] ?? "application/octet-stream";
    res.writeHead(200, {
      "content-type": type,
      "content-length": stat.size,
      "cache-control": "no-cache",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    const data = await fs.readFile(file);
    res.end(data);
  };

  // ------------------------------------------------------------------- api

  const handleApi = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> => {
    const method = req.method ?? "GET";
    const p = url.pathname;

    if (p === "/api/config") {
      if (method === "GET") {
        const cfg = await loadConfig();
        sendJson(res, 200, {
          hasApiKey: Boolean(resolveApiKey(cfg)),
          hasClaudeLogin: hasClaudeCodeLogin(),
          port: opts.port,
        });
        return;
      }
      if (method === "POST") {
        const body = await readJsonBody(req);
        if (!isRecord(body)) throw new HttpError(400, "body must be an object");
        const key = body.anthropicApiKey;
        if (key !== undefined && key !== null && typeof key !== "string") {
          throw new HttpError(400, "anthropicApiKey must be a string");
        }
        const cfg = await saveConfig({ anthropicApiKey: typeof key === "string" ? key.trim() : undefined });
        log(typeof key === "string" && key.trim() ? "API key saved to config" : "API key cleared from config");
        sendJson(res, 200, {
          ok: true,
          hasApiKey: Boolean(resolveApiKey(cfg)),
          hasClaudeLogin: hasClaudeCodeLogin(),
          port: opts.port,
        });
        return;
      }
      throw new HttpError(405, "method not allowed");
    }

    if (p === "/api/campaigns") {
      if (method === "GET") {
        sendJson(res, 200, await opts.campaigns.list());
        return;
      }
      if (method === "POST") {
        const input = parseCreateInput(await readJsonBody(req));
        const result = await opts.campaigns.create(input);
        log(`created campaign "${result.slug}" (${input.mode}, ${input.partySize} agent players${input.libraryCampaign ? `, library:${input.libraryCampaign}` : ""})`);
        sendJson(res, 201, result);
        return;
      }
      throw new HttpError(405, "method not allowed");
    }

    if (p === "/api/library") {
      if (method !== "GET") throw new HttpError(405, "method not allowed");
      sendJson(res, 200, await opts.campaigns.library());
      return;
    }

    const sub = /^\/api\/campaigns\/([^/]+)\/(characters|world)$/.exec(p);
    if (sub) {
      if (method !== "GET") throw new HttpError(405, "method not allowed");
      let slug: string;
      try {
        slug = decodeURIComponent(sub[1]!);
      } catch {
        throw new HttpError(400, "bad campaign slug");
      }
      if (!isValidSlug(slug)) throw new HttpError(400, "bad campaign slug");
      if (sub[2] === "characters") {
        sendJson(res, 200, await opts.campaigns.listCharacters(slug));
      } else {
        sendJson(res, 200, { text: await opts.campaigns.readWorld(slug) });
      }
      return;
    }

    throw new HttpError(404, "not found");
  };

  const server = http.createServer((req, res) => {
    const url = parseUrl(req.url, host);
    if (!url) {
      sendJson(res, 400, { error: "bad URL" });
      return;
    }
    const run = url.pathname.startsWith("/api/") ? handleApi(req, res, url) : serveStatic(req, res, url.pathname);
    run.catch((err: unknown) => {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof Error ? err.message : String(err);
      if (status >= 500) log(`error ${req.method} ${url.pathname}:`, err);
      if (res.headersSent) {
        res.end();
        return;
      }
      sendJson(res, status, { error: message });
    });
  });

  // -------------------------------------------------------------- websocket

  // Commands are small JSON; a frame bigger than this is a mistake or abuse.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  server.on("upgrade", (req, socket, head) => {
    const url = parseUrl(req.url, host);
    if (!url || url.pathname !== "/ws") {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }
    const slug = url.searchParams.get("campaign")?.trim();
    if (!slug || !isValidSlug(slug)) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req, slug);
    });
  });

  wss.on("connection", (ws: WebSocket, _req: http.IncomingMessage, slug: string) => {
    let set = sockets.get(slug);
    if (!set) {
      set = new Set();
      sockets.set(slug, set);
    }
    set.add(ws);
    log(`ws connect campaign="${slug}" (${set.size} open)`);

    const sendEvent = (event: GameEvent): void => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
    };

    let engine: GameEngine | undefined;
    getEngine(slug)
      .then((e) => {
        engine = e;
        sendEvent({ type: "ready", snapshot: e.snapshot() });
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        log(`engine for "${slug}" failed:`, message);
        sendEvent({ type: "error", message: `Could not start the game engine: ${message}` });
        ws.close(1011, "engine failed");
      });

    ws.on("message", (data) => {
      let cmd: ClientCommand;
      try {
        const parsed: unknown = JSON.parse(data.toString());
        if (!isRecord(parsed) || typeof parsed.type !== "string") throw new Error("command must have a string type");
        cmd = parsed as ClientCommand;
      } catch (err) {
        sendEvent({ type: "error", message: `Bad command: ${err instanceof Error ? err.message : String(err)}` });
        return;
      }
      if (!engine) {
        sendEvent({ type: "error", message: "Engine is still starting; try again in a moment." });
        return;
      }
      try {
        switch (cmd.type) {
          case "say": {
            if (typeof cmd.text !== "string" || !cmd.text.trim()) {
              sendEvent({ type: "error", message: "say requires non-empty text" });
              return;
            }
            if (cmd.text.length > MAX_SAY_CHARS) {
              sendEvent({ type: "error", message: `That message is too long (${cmd.text.length} characters; the limit is ${MAX_SAY_CHARS}).` });
              return;
            }
            const to = cmd.to;
            const toOk = to === undefined || typeof to === "string" || (Array.isArray(to) && to.every((t) => typeof t === "string"));
            if (!toOk) {
              sendEvent({ type: "error", message: "to must be a seat id or an array of seat ids" });
              return;
            }
            log(`say campaign="${slug}" to=${JSON.stringify(to ?? "table")} ${cmd.text.length} chars`);
            engine.send({ type: "say", text: cmd.text, to });
            return;
          }
          case "interrupt":
            log(`interrupt campaign="${slug}"`);
            void engine.interrupt().catch((err: unknown) => sendEvent({ type: "error", message: String(err) }));
            return;
          case "refresh":
            sendEvent({ type: "ready", snapshot: engine.snapshot() });
            return;
          default:
            sendEvent({ type: "error", message: `Unknown command type: ${String((cmd as { type: unknown }).type)}` });
        }
      } catch (err) {
        sendEvent({ type: "error", message: err instanceof Error ? err.message : String(err) });
      }
    });

    ws.on("close", () => {
      set!.delete(ws);
      if (set!.size === 0) sockets.delete(slug);
      log(`ws close campaign="${slug}" (${set!.size} open)`);
    });
    ws.on("error", (err) => log(`ws error campaign="${slug}":`, err.message));
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : opts.port;
  const url = `http://${host}:${port}/`;
  log(`listening on ${url} (web: ${webDir})`);

  return {
    host,
    port,
    url,
    server,
    async close() {
      for (const set of sockets.values()) for (const ws of set) ws.close(1001, "server shutting down");
      sockets.clear();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      const stops = [...engines.values()].map((p) => p.then((e) => e.stop()).catch(() => {}));
      engines.clear();
      await Promise.all(stops);
      await new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
    },
  };
}
