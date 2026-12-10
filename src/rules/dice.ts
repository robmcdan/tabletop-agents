/**
 * Dice expression parser and roller.
 *
 * Supported forms: "d20", "1d20+5", "2d6+3", "4d6kh3" (keep highest 3),
 * "4d6dl1" (drop lowest 1), "2d20kh1" / "2d20kl1", "1d8+1d6+2", "-1d4",
 * bare constants ("5"), and whitespace anywhere between tokens.
 */

export type KeepMode = "kh" | "kl" | "dh" | "dl";

export interface DiceTerm {
  count: number;
  die: number;
  keep?: { mode: KeepMode; n: number };
  /** +1 or -1 */
  sign: 1 | -1;
}

export interface ParsedDice {
  expr: string;
  terms: DiceTerm[];
  /** Sum of all constant terms */
  modifier: number;
}

export interface RollGroup {
  die: number;
  /** Every die rolled, in order */
  results: number[];
  /** Dice that count toward the total */
  kept: number[];
  /** Dice discarded by keep/drop or by advantage/disadvantage */
  dropped: number[];
  /** True when this group subtracts from the total */
  negative?: boolean;
  /** "advantage" | "disadvantage" when the roll was doubled for that reason */
  mode?: "advantage" | "disadvantage";
}

export interface RollResult {
  expr: string;
  total: number;
  rolls: RollGroup[];
  modifier: number;
  /** The kept d20 when the expression has exactly one d20 term that keeps one die */
  natural?: number;
  critical?: "hit" | "miss";
}

export interface RollOptions {
  advantage?: boolean;
  disadvantage?: boolean;
  /** Random source returning [0, 1). Defaults to Math.random. */
  rng?: () => number;
}

const TERM_RE = /^(\d*)d(\d+)(?:(kh|kl|dh|dl)(\d+))?$/i;

export function parseDice(expr: string): ParsedDice {
  const cleaned = expr.replace(/\s+/g, "").toLowerCase();
  if (!cleaned) throw new Error(`Empty dice expression`);
  // Split on + and - while keeping the sign.
  const tokens = cleaned.match(/[+-]?[^+-]+/g);
  if (!tokens || tokens.join("") !== cleaned) throw new Error(`Invalid dice expression: "${expr}"`);
  const terms: DiceTerm[] = [];
  let modifier = 0;
  for (const raw of tokens) {
    let sign: 1 | -1 = 1;
    let body = raw;
    if (body.startsWith("+")) body = body.slice(1);
    else if (body.startsWith("-")) { sign = -1; body = body.slice(1); }
    if (!body) throw new Error(`Invalid dice expression: "${expr}"`);
    if (/^\d+$/.test(body)) {
      modifier += sign * Number(body);
      continue;
    }
    const m = TERM_RE.exec(body);
    if (!m) throw new Error(`Invalid dice term "${raw}" in "${expr}"`);
    const count = m[1] === "" ? 1 : Number(m[1]);
    const die = Number(m[2]);
    if (count < 1 || count > 1000) throw new Error(`Dice count out of range in "${raw}"`);
    if (die < 1 || die > 1000) throw new Error(`Die size out of range in "${raw}"`);
    const term: DiceTerm = { count, die, sign };
    if (m[3]) {
      const n = Number(m[4]);
      if (n < 0 || n > count) throw new Error(`Keep/drop count out of range in "${raw}"`);
      term.keep = { mode: m[3] as KeepMode, n };
    }
    terms.push(term);
  }
  return { expr: expr.trim(), terms, modifier };
}

/** Seedable PRNG (mulberry32). Returns a function producing [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rollDie(die: number, rng: () => number): number {
  return 1 + Math.floor(rng() * die);
}

function applyKeep(results: number[], keep?: { mode: KeepMode; n: number }): { kept: number[]; dropped: number[] } {
  if (!keep) return { kept: [...results], dropped: [] };
  const indexed = results.map((v, i) => ({ v, i }));
  const asc = [...indexed].sort((a, b) => a.v - b.v || a.i - b.i);
  let keptSet: Set<number>;
  switch (keep.mode) {
    case "kh": keptSet = new Set(asc.slice(asc.length - keep.n).map((x) => x.i)); break;
    case "kl": keptSet = new Set(asc.slice(0, keep.n).map((x) => x.i)); break;
    case "dh": keptSet = new Set(asc.slice(0, asc.length - keep.n).map((x) => x.i)); break;
    case "dl": keptSet = new Set(asc.slice(keep.n).map((x) => x.i)); break;
  }
  const kept: number[] = [];
  const dropped: number[] = [];
  indexed.forEach(({ v, i }) => (keptSet.has(i) ? kept : dropped).push(v));
  return { kept, dropped };
}

export function roll(expr: string | ParsedDice, opts: RollOptions = {}): RollResult {
  const parsed = typeof expr === "string" ? parseDice(expr) : expr;
  const rng = opts.rng ?? Math.random;
  // Advantage and disadvantage cancel each other out (2024 rules).
  const mode: "advantage" | "disadvantage" | undefined =
    opts.advantage && !opts.disadvantage ? "advantage"
      : opts.disadvantage && !opts.advantage ? "disadvantage"
        : undefined;

  const d20Terms = parsed.terms.filter((t) => t.die === 20);
  const singleD20 = d20Terms.length === 1 ? d20Terms[0] : undefined;

  const rolls: RollGroup[] = [];
  let total = parsed.modifier;
  for (const term of parsed.terms) {
    let group: RollGroup;
    if (mode && term === singleD20 && term.count === 1 && !term.keep) {
      const a = rollDie(20, rng);
      const b = rollDie(20, rng);
      const keptVal = mode === "advantage" ? Math.max(a, b) : Math.min(a, b);
      const droppedVal = keptVal === a ? b : a;
      group = { die: 20, results: [a, b], kept: [keptVal], dropped: [droppedVal], mode };
    } else {
      const results = Array.from({ length: term.count }, () => rollDie(term.die, rng));
      const { kept, dropped } = applyKeep(results, term.keep);
      group = { die: term.die, results, kept, dropped };
    }
    if (term.sign < 0) group.negative = true;
    const sum = group.kept.reduce((s, v) => s + v, 0);
    total += term.sign * sum;
    rolls.push(group);
  }

  const result: RollResult = { expr: parsed.expr, total, rolls, modifier: parsed.modifier };
  if (singleD20) {
    const group = rolls[parsed.terms.indexOf(singleD20)];
    if (group.kept.length === 1) {
      result.natural = group.kept[0];
      if (result.natural === 20) result.critical = "hit";
      else if (result.natural === 1) result.critical = "miss";
    }
  }
  return result;
}

/** "1d20+5: [14]+5 = 19"; dropped dice are shown in parentheses: "[17 (3)]". */
export function formatRoll(result: RollResult): string {
  const parts: string[] = [];
  result.rolls.forEach((g, i) => {
    const dice = [
      ...g.kept.map(String),
      ...g.dropped.map((d) => `(${d})`),
    ].join(", ");
    const body = `[${dice}]`;
    if (i === 0) parts.push(g.negative ? `-${body}` : body);
    else parts.push(g.negative ? `-${body}` : `+${body}`);
  });
  if (result.modifier !== 0 || result.rolls.length === 0) {
    const m = result.modifier;
    parts.push(parts.length === 0 ? String(m) : (m < 0 ? `${m}` : `+${m}`));
  }
  const modeTag = result.rolls.find((g) => g.mode)?.mode;
  const tag = modeTag === "advantage" ? " (adv)" : modeTag === "disadvantage" ? " (dis)" : "";
  return `${result.expr}${tag}: ${parts.join("")} = ${result.total}`;
}

/** Average value of an expression (dice average + modifier), ignoring keep/drop. */
export function averageRoll(expr: string | ParsedDice): number {
  const parsed = typeof expr === "string" ? parseDice(expr) : expr;
  let total = parsed.modifier;
  for (const t of parsed.terms) {
    const n = t.keep ? (t.keep.mode.startsWith("k") ? t.keep.n : t.count - t.keep.n) : t.count;
    total += t.sign * n * ((t.die + 1) / 2);
  }
  return total;
}
