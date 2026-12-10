/**
 * Local app configuration stored at ~/.config/tabletop-agents/config.json.
 *
 * The app can authenticate to Anthropic either with an API key (from the
 * environment or this config file) or by reusing an existing Claude Code
 * login, which the Agent SDK picks up on its own.
 */
import { promises as fs, existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export interface DefaultModels {
  coordinator?: string;
  dm?: string;
  player?: string;
  scribe?: string;
}

export interface AppConfig {
  anthropicApiKey?: string;
  port?: number;
  defaultModels?: DefaultModels;
}

export const DEFAULT_PORT = 4321;

export function configDir(): string {
  const xdg = process.env.XDG_CONFIG_HOME;
  const base = xdg && xdg.length > 0 ? xdg : path.join(os.homedir(), ".config");
  return path.join(base, "tabletop-agents");
}

export function configPath(): string {
  return path.join(configDir(), "config.json");
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function sanitize(raw: unknown): AppConfig {
  if (!isRecord(raw)) return {};
  const out: AppConfig = {};
  if (typeof raw.anthropicApiKey === "string" && raw.anthropicApiKey.trim()) {
    out.anthropicApiKey = raw.anthropicApiKey.trim();
  }
  if (typeof raw.port === "number" && Number.isInteger(raw.port) && raw.port > 0 && raw.port < 65536) {
    out.port = raw.port;
  }
  if (isRecord(raw.defaultModels)) {
    const dm: DefaultModels = {};
    for (const k of ["coordinator", "dm", "player", "scribe"] as const) {
      const v = raw.defaultModels[k];
      if (typeof v === "string" && v.trim()) dm[k] = v.trim();
    }
    if (Object.keys(dm).length > 0) out.defaultModels = dm;
  }
  return out;
}

export async function loadConfig(): Promise<AppConfig> {
  try {
    const text = await fs.readFile(configPath(), "utf8");
    return sanitize(JSON.parse(text));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return {};
    // Corrupt file: treat as empty rather than crash the app.
    return {};
  }
}

export function loadConfigSync(): AppConfig {
  try {
    return sanitize(JSON.parse(readFileSync(configPath(), "utf8")));
  } catch {
    return {};
  }
}

/**
 * Merge `patch` into the stored config and write it back with mode 0600.
 * Setting a key to `undefined` or `null` removes it.
 */
export async function saveConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const current = await loadConfig();
  const merged: Record<string, unknown> = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === null || v === "") delete merged[k];
    else merged[k] = v;
  }
  const next = sanitize(merged);
  await fs.mkdir(configDir(), { recursive: true, mode: 0o700 });
  const file = configPath();
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  await fs.rename(tmp, file);
  await fs.chmod(file, 0o600).catch(() => {});
  return next;
}

/** API key from the environment first, then the config file. */
export function resolveApiKey(config?: AppConfig): string | undefined {
  const env = process.env.ANTHROPIC_API_KEY;
  if (env && env.trim()) return env.trim();
  const cfg = config ?? loadConfigSync();
  return cfg.anthropicApiKey ?? undefined;
}

/**
 * Best-effort detection of an existing Claude Code login. Only checks for
 * file existence and the presence of an `oauthAccount` key; never keeps
 * token material around.
 */
export function hasClaudeCodeLogin(): boolean {
  const home = os.homedir();
  const configDirOverride = process.env.CLAUDE_CONFIG_DIR;
  const claudeDir = configDirOverride && configDirOverride.length > 0 ? configDirOverride : path.join(home, ".claude");
  try {
    if (existsSync(path.join(claudeDir, ".credentials.json"))) return true;
  } catch {
    /* ignore */
  }
  for (const candidate of [path.join(claudeDir, ".claude.json"), path.join(home, ".claude.json")]) {
    try {
      if (!existsSync(candidate)) continue;
      const parsed: unknown = JSON.parse(readFileSync(candidate, "utf8"));
      if (isRecord(parsed) && isRecord(parsed.oauthAccount)) return true;
    } catch {
      /* ignore unreadable or malformed file */
    }
  }
  return false;
}
