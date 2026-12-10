/**
 * Extract the narrative rules chapters from the plain-text SRD 5.2.1 PDF dump
 * into markdown under data/srd/2024/rules/, plus a section index
 * (rules/index.json) so a tool can fetch one section such as
 * "Rules Glossary > Grappled" or "Playing the Game > Combat".
 *
 * Deterministic: the same input text produces the same output. Cleanup is
 * limited to PDF artifacts (page headers/footers, soft hyphens and line
 * wrapping, mangled small-caps sidebar titles, spaces before punctuation).
 * The rules text itself is not rewritten.
 *
 * Usage: npx tsx scripts/extract-rules.ts [path/to/SRD_CC_v5.2.1.txt]
 * Default source: data/srd/2024/SRD_CC_v5.2.1.txt (not committed). To produce
 * it, download the SRD 5.2.1 PDF from https://www.dndbeyond.com/srd and dump
 * it with pypdf, one line per PDF line, each page preceded by a blank line and
 * a "=====PAGE N=====" marker:
 *
 *   from pypdf import PdfReader
 *   r = PdfReader("SRD_CC_v5.2.1.pdf")
 *   with open("SRD_CC_v5.2.1.txt", "w") as f:
 *       for i, p in enumerate(r.pages, 1):
 *           f.write(f"\n=====PAGE {i}=====\n" + p.extract_text() + "\n")
 *
 * Environment: SRD_RULES_OUT overrides the output directory; SRD_DEBUG=<prefix>
 * prints heading-detection decisions for lines starting with that prefix.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(here, "..", "data", "srd", "2024");
const src = process.argv[2] ? resolve(process.argv[2]) : join(dataDir, "SRD_CC_v5.2.1.txt");
/** Output directory; override with SRD_RULES_OUT (used for experiments). */
const outDir = process.env.SRD_RULES_OUT ? resolve(process.env.SRD_RULES_OUT) : join(dataDir, "rules");

interface ChapterSpec {
  file: string;
  /** Chapter title as it appears in the Contents and the body. */
  title: string;
  /** First PDF page of the chapter (the chapter heading is on this page). */
  startPage: number;
  /** First PDF page after the chapter (exclusive). */
  endPage: number;
  /** Stop before this heading if it appears (cuts the spell descriptions off the Spells chapter). */
  stopAtHeading?: string;
  /** Headings not in the Contents that should still be level-2 sections. */
  extraSections?: string[];
  /** Glossary mode: every entry is a heading; no subtitle lines. */
  glossary?: boolean;
}

const CHAPTERS: ChapterSpec[] = [
  { file: "playing-the-game.md", title: "Playing the Game", startPage: 5, endPage: 19 },
  { file: "character-creation.md", title: "Character Creation", startPage: 19, endPage: 28 },
  { file: "equipment.md", title: "Equipment", startPage: 89, endPage: 104 },
  { file: "spellcasting.md", title: "Spells", startPage: 104, endPage: 107, stopAtHeading: "Spell Descriptions" },
  { file: "rules-glossary.md", title: "Rules Glossary", startPage: 176, endPage: 192, extraSections: ["Glossary Conventions", "Rules Definitions"], glossary: true },
  { file: "gameplay-toolbox.md", title: "Gameplay Toolbox", startPage: 192, endPage: 204 },
];

export interface SectionEntry {
  chapter: string;
  file: string;
  heading: string;
  slug: string;
  level: number;
  /** "Chapter > Section > Subsection" */
  path: string;
  /** 1-based line in the markdown file where the heading sits. */
  startLine: number;
  /** 1-based exclusive end line in the markdown file. */
  endLine: number;
}

// ---------------------------------------------------------------- helpers

const PAGE_RE = /^=====PAGE (\d+)=====$/;
const HEADER_TEXT = "System Reference Document 5.2.1";
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "of", "on", "or", "the", "to", "vs", "with", "per", "up", "out", "without", "versus", "nor", "if", "than"]);
/** Wrapped prose lines in the source are almost always at least this long. */
const FULL_LINE = 48;
/** A line this long (or ending a sentence) counts as prose when it follows a heading. */
const PROSE_LINE = 45;

function norm(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

export function slugify(s: string): string {
  return s
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\([^)]*\)/g, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function titleCase(s: string): string {
  return s
    .split(/\s+/)
    .map((w, i) => {
      const lw = w.toLowerCase();
      if (i > 0 && SMALL_WORDS.has(lw)) return lw;
      return lw.charAt(0).toUpperCase() + lw.slice(1);
    })
    .join(" ");
}

/** Mangled small-caps sidebar titles look like "sEllinG EquipMEnt". */
function isSmallCapsTitle(line: string): boolean {
  const t = line.trim();
  if (t.length < 4 || t.length > 60) return false;
  if (!/^[A-Za-z0-9’' ,\-]+$/.test(t)) return false;
  if (!/[a-z][A-Z]/.test(t)) return false;
  if (/\d/.test(t) && !/\b(at|level)\b/i.test(t)) return false;
  return true;
}

/** All-lowercase small-caps sidebar titles ("round down"). */
function isLowercaseTitle(line: string): boolean {
  return /^[a-z][a-z ]{1,30}$/.test(line) && line.split(" ").length <= 4;
}

function endsSentence(s: string): boolean {
  return /[.!?:;”")\]]$/.test(s.trim());
}

function isTitleCase(s: string): boolean {
  const words = s.replace(/\[[^\]]*\]/g, "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 10) return false;
  return words.every((w, i) => {
    const bare = w.replace(/^[(“"]+|[)”",]+$/g, "");
    if (bare === "") return false;
    if (/^\d[\d,.–\-+×/]*[a-z]*$/.test(bare) || /^d\d+$/i.test(bare) || /^[+\-×]/.test(bare)) return true;
    if (i > 0 && SMALL_WORDS.has(bare.toLowerCase())) return true;
    return /^[A-Z0-9]/.test(bare);
  });
}

/** Short, Title Case, no sentence punctuation: a heading or a table/list cell. */
function isTitleLike(line: string): boolean {
  const t = line.trim();
  if (t.length < 2 || t.length > (/\)$/.test(t) ? 50 : 40)) return false;
  if (/^ /.test(line)) return false; // paragraph-indented
  if (/[.!?:;,]$/.test(t)) return false;
  if (/\. |\/|…/.test(t)) return false;
  if (/: /.test(t) && !/^Step \d+:/.test(t)) return false;
  if (/^Levels? [A-Z]/.test(t)) return false; // table headers such as "Levels Pit Depth Damage"
  if (/\d+ (CP|SP|EP|GP|PP)$/.test(t)) return false; // price rows such as "Modest 1 SP"
  if (/^Step \d+:/.test(t)) return true;
  if (!/^[A-Z]/.test(t)) return false;
  if (/^[A-Z]{1,3}$/.test(t)) return false; // bare abbreviations such as "DC"
  if ((t.match(/\(/g) ?? []).length !== (t.match(/\)/g) ?? []).length) return false; // wrapped fragment
  return isTitleCase(t);
}

/** A short unpunctuated cell-like line: a list item or table row, or a heading. */
function isRowLike(line: string): boolean {
  const t = line.trim();
  return t.length > 0 && t.length <= 40 && !/^ /.test(line) && /^[A-Z]/.test(t) && !endsSentence(t) && !/: /.test(t);
}

/** "Deadly Trap (Levels 1-4)", "Trigger: ...", "Ingested Poison": metadata lines under a heading. */
function isMetaLine(line: string): boolean {
  const t = line.trim();
  if (/^ /.test(line) || t.length < 2) return false;
  if (t.length <= 80 && /^[A-Z][a-z]+( [A-Za-z]+)?:\s+\S/.test(t)) return true;
  if (t.length > 60) return false;
  return isTitleLike(line);
}

/** Alphabetical sort key for list/table continuation checks. */
function sortKey(s: string): string {
  return s.replace(/\[[^\]]*\]/g, "").replace(/\([^)]*\)/g, "").trim().toLowerCase();
}

// ---------------------------------------------------------------- TOC

interface TocEntry { title: string; page: number | null }

function parseToc(lines: string[]): TocEntry[] {
  const start = lines.findIndex((l) => l.trim() === "Contents");
  const end = lines.findIndex((l, i) => i > start && PAGE_RE.test(l) && Number(PAGE_RE.exec(l)![1]) >= 5);
  const entries: TocEntry[] = [];
  let pending = "";
  for (let i = start + 1; i < end; i++) {
    const raw = lines[i];
    if (!raw.trim() || PAGE_RE.test(raw) || raw.trim() === HEADER_TEXT || /^\d+$/.test(raw.trim())) continue;
    const m = /^(.*?)\s*(?:\.{2,}|\s{2,}|\s)\s*(\d*)\s*$/.exec(raw);
    const hasLeader = /\.{2,}/.test(raw) || /\s\d+\s*$/.test(raw);
    if (!hasLeader) { pending += (pending ? " " : "") + raw.trim(); continue; }
    const title = ((pending ? pending + " " : "") + (m ? m[1] : raw).replace(/\.+$/, "").trim()).replace(/\s+/g, " ");
    const page = m && m[2] ? Number(m[2]) : null;
    pending = "";
    if (title) entries.push({ title, page });
  }
  return entries;
}

/** TOC entries belonging to a chapter: from its own entry up to the next chapter. */
function tocForChapter(toc: TocEntry[], chapter: ChapterSpec): string[] {
  const i = toc.findIndex((e) => norm(e.title) === norm(chapter.title) && e.page === chapter.startPage);
  if (i < 0) throw new Error(`TOC entry for chapter "${chapter.title}" (page ${chapter.startPage}) not found`);
  const out: string[] = [];
  for (let j = i + 1; j < toc.length; j++) {
    const e = toc[j];
    if (e.page !== null && e.page >= chapter.endPage) break;
    out.push(e.title);
  }
  return out;
}

// ---------------------------------------------------------------- body processing

/** Lines of the raw text for pages [startPage, endPage), with page furniture removed. */
function slicePages(lines: string[], startPage: number, endPage: number): string[] {
  const out: string[] = [];
  let page = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const pm = PAGE_RE.exec(l);
    if (pm) {
      page = Number(pm[1]);
      if (page >= endPage) break;
      if (lines[i + 1]?.trim() === HEADER_TEXT) i++;
      if (lines[i + 1]?.trim() === String(page)) i++;
      continue;
    }
    // The blank line before each page marker is a page-break artifact, not a
    // paragraph break (paragraphs are marked by a leading space instead).
    if (!l.trim() && PAGE_RE.test(lines[i + 1] ?? "")) continue;
    if (page >= startPage) out.push(l.replace(/\s+$/, ""));
  }
  return out;
}

function buildWordSet(lines: string[]): Set<string> {
  const set = new Set<string>();
  for (const l of lines) for (const w of l.toLowerCase().match(/[a-z]{3,}/g) ?? []) set.add(w);
  return set;
}

/** Join soft-hyphenated and wrapped lines back into logical lines. */
function joinWrapped(lines: string[], words: Set<string>, headings: Set<string>): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    let cur = lines[i];
    let lastSegLen = cur.trim().length; // length of the last physical line merged into cur
    i++;
    while (i < lines.length) {
      const next = lines[i];
      if (!next.trim() || !cur.trim()) break;
      const nt = next.trim();
      const after = lines[i + 1]?.trim() ?? "";
      if (/ -$/.test(cur)) { // soft hyphen artifact: "in -" + "teraction"
        cur = cur.replace(/ -$/, "") + nt;
        lastSegLen = nt.length;
        i++;
        continue;
      }
      if (/[a-z]-$/.test(cur) && /^[a-z]/.test(nt)) { // "crea-" + "ture"
        const a = /([a-z]+)-$/.exec(cur)![1];
        const b = /^([a-z]+)/.exec(nt)![1];
        cur = words.has(a + b) ? cur.replace(/-$/, "") + nt : cur + nt;
        lastSegLen = nt.length;
        i++;
        continue;
      }
      if (/^[a-z]/.test(nt) && !/^ /.test(next)) { // wrapped sentence continues in lowercase
        // ...unless this is a sidebar title ("rEstinG", "round down") rather than a continuation.
        if (isSmallCapsTitle(nt)) break;
        if (/[.!?]$/.test(cur.trim()) && isLowercaseTitle(nt) && after.length >= PROSE_LINE) break;
        cur = cur.replace(/\s+$/, "") + " " + nt;
        lastSegLen = nt.length;
        i++;
        continue;
      }
      // A full-width line without sentence punctuation wrapped mid-sentence even
      // when the next line starts with a capital.
      // A heading whose parenthetical wrapped: "Spell Scroll (Cantrip or" + "Level 1, 50 GP)".
      if (/\([^)]*$/.test(cur) && /^[^(]*\)/.test(nt) && nt.length <= 40 && cur.trim().length <= 40) {
        cur = cur.replace(/\s+$/, "") + " " + nt;
        lastSegLen = nt.length;
        i++;
        continue;
      }
      const nextLooksLikeHeading = headings.has(norm(nt)) || isSmallCapsTitle(nt) || (isTitleLike(next) && after.length >= PROSE_LINE);
      if (lastSegLen >= FULL_LINE && !endsSentence(cur) && /^[A-Z“(]/.test(nt) && !/^ /.test(next) && !nextLooksLikeHeading) {
        cur = cur.replace(/\s+$/, "") + " " + nt;
        lastSegLen = nt.length;
        i++;
        continue;
      }
      break;
    }
    out.push(cur);
  }
  return out;
}

function tidy(s: string): string {
  return s
    .replace(/[ \t]+/g, " ")
    .replace(/ ([.,;:!?])/g, "$1")
    .replace(/https?:\/ \//g, "https://")
    .trimEnd();
}

type Kind = { kind: "text" | "blank" | "subtitle" } | { kind: "h"; level: number; text: string };

function processChapter(spec: ChapterSpec, raw: string[], toc: TocEntry[], words: Set<string>): { markdown: string; sections: SectionEntry[]; missed: string[] } {
  const tocHeadings = [...(spec.extraSections ?? []), ...tocForChapter(toc, spec)];
  let lines = slicePages(raw, spec.startPage, spec.endPage);
  lines = joinWrapped(lines, words, new Set(tocHeadings.map(norm)));

  // Locate and remove the chapter heading (it may be split over two lines).
  const target = norm(spec.title);
  let found = false;
  for (let i = 0; i < Math.min(lines.length, 80); i++) {
    if (norm(lines[i]) === target) { lines.splice(i, 1); found = true; break; }
    if (lines[i + 1] !== undefined && norm(lines[i] + lines[i + 1]) === target) { lines.splice(i, 2); found = true; break; }
  }
  if (!found) throw new Error(`Chapter heading "${spec.title}" not found on page ${spec.startPage}`);

  if (spec.stopAtHeading) {
    const k = lines.findIndex((l) => norm(l) === norm(spec.stopAtHeading!));
    if (k >= 0) lines = lines.slice(0, k);
  }

  const missed: string[] = [];
  const kinds: Kind[] = lines.map((l) => (l.trim() ? { kind: "text" } : { kind: "blank" }));

  const prevOk = (i: number): boolean => {
    for (let j = i - 1; j >= 0; j--) {
      if (kinds[j].kind === "blank" || kinds[j].kind === "h") return true;
      const p = lines[j].trim();
      return p.length <= 40 || endsSentence(p);
    }
    return true;
  };
  const isProse = (i: number): boolean => {
    const l = lines[i];
    if (l === undefined || /^ /.test(l)) return false;
    const n = l.trim();
    if (!/^[A-Z“"(]/.test(n)) return false;
    return n.length >= PROSE_LINE || /[.!?”]$/.test(n);
  };

  // Level-2 headings from the Contents, matched in document order.
  let pos = 0;
  for (const h of tocHeadings) {
    const t = norm(h);
    let hit = -1;
    for (let i = pos; i < lines.length; i++) {
      if (kinds[i].kind !== "text") continue;
      const n1 = norm(lines[i]);
      if (n1 === t && lines[i + 1]?.trim()) { hit = i; break; }
      if (lines[i + 1] !== undefined && n1 && n1.length < t.length && norm(lines[i] + lines[i + 1]) === t) {
        lines[i] = lines[i].trim() + " " + lines[i + 1].trim();
        lines.splice(i + 1, 1); kinds.splice(i + 1, 1);
        hit = i; break;
      }
    }
    if (hit < 0) { missed.push(h); continue; }
    kinds[hit] = { kind: "h", level: 2, text: lines[hit].trim() };
    pos = hit + 1;
  }

  // A short unpunctuated line that sorts after the short unpunctuated line
  // before it is the next item of an alphabetical list or table, not a heading.
  // Requires at least two such lines before it so a heading that merely follows
  // a one-line table does not get swallowed.
  const continuesList = (i: number): boolean => {
    const prev: string[] = [];
    for (let j = i - 1; j >= 0 && prev.length < 2; j--) {
      if (kinds[j].kind === "blank") continue;
      if (kinds[j].kind !== "text" || !isRowLike(lines[j])) break;
      prev.push(lines[j]);
    }
    if (prev.length < 2) return false;
    const sortedRun = sortKey(prev[0]).localeCompare(sortKey(prev[1])) >= 0;
    return sortedRun && sortKey(lines[i]).localeCompare(sortKey(prev[0])) >= 0;
  };

  // Level-3 headings: sidebar titles and Title Case lines introducing prose.
  for (let i = 0; i < lines.length; i++) {
    if (kinds[i].kind !== "text") continue;
    const t = lines[i].trim();
    if (isSmallCapsTitle(t)) { kinds[i] = { kind: "h", level: 3, text: titleCase(t) }; continue; }
    if (isLowercaseTitle(t) && prevOk(i) && isProse(i + 1)) { kinds[i] = { kind: "h", level: 3, text: titleCase(t) }; continue; }
    if (process.env.SRD_DEBUG && t.startsWith(process.env.SRD_DEBUG)) {
      console.error(`debug "${t}": titleLike=${isTitleLike(lines[i])} prevOk=${prevOk(i)} continues=${continuesList(i)} prose+1=${isProse(i + 1)} meta+1=${isMetaLine(lines[i + 1] ?? "")} meta+2=${isMetaLine(lines[i + 2] ?? "")} meta+3=${isMetaLine(lines[i + 3] ?? "")} prose+4=${isProse(i + 4)}`);
    }
    if (!isTitleLike(lines[i]) || !prevOk(i) || continuesList(i)) continue;
    if (isProse(i + 1)) { kinds[i] = { kind: "h", level: 3, text: t }; continue; }
    // Heading + up to three metadata lines + prose, e.g. poisons ("Ingested
    // Poison"), traps ("Deadly Trap (Levels 1-4)", "Trigger: ...", "Duration: ...").
    let n = 0;
    while (n < 3 && kinds[i + 1 + n]?.kind === "text" && isMetaLine(lines[i + 1 + n])) n++;
    if (n > 0 && isProse(i + 1 + n)) {
      kinds[i] = { kind: "h", level: 3, text: t };
      for (let k = 1; k <= n; k++) kinds[i + k] = { kind: "subtitle" };
      i += n;
    }
  }

  // Emit markdown and the section index.
  const out: string[] = [`# ${spec.title}`, ""];
  const sections: SectionEntry[] = [];
  const slugs = new Set<string>();
  let currentH2: string | null = null;
  let lastWasBlank = true;
  const open: SectionEntry[] = [];
  const closeDownTo = (level: number) => {
    while (open.length && open[open.length - 1].level >= level) {
      const s = open.pop()!;
      let end = out.length;
      while (end > s.startLine && !out[end - 1].trim()) end--;
      s.endLine = end + 1;
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const k = kinds[i];
    if (k.kind === "blank") {
      if (!lastWasBlank) { out.push(""); lastWasBlank = true; }
      continue;
    }
    if (k.kind === "h") {
      closeDownTo(k.level);
      if (!lastWasBlank) out.push("");
      const text = tidy(k.text);
      if (k.level === 2) currentH2 = text;
      const base = slugify(text) || "section";
      let slug = base;
      let n = 2;
      while (slugs.has(slug)) slug = `${base}-${n++}`;
      slugs.add(slug);
      const path = k.level === 2 || !currentH2 ? `${spec.title} > ${text}` : `${spec.title} > ${currentH2} > ${text}`;
      const entry: SectionEntry = { chapter: spec.title, file: spec.file, heading: text, slug, level: k.level, path, startLine: out.length + 1, endLine: 0 };
      sections.push(entry);
      open.push(entry);
      out.push(`${"#".repeat(k.level)} ${text}`, "");
      lastWasBlank = true;
      continue;
    }
    if (k.kind === "subtitle") {
      out.push(`*${tidy(lines[i].trim())}*`, "");
      lastWasBlank = true;
      continue;
    }
    const rawLine = lines[i];
    if (/^ /.test(rawLine) && !lastWasBlank) out.push("");
    out.push(tidy(rawLine.trim()));
    lastWasBlank = false;
  }
  closeDownTo(0);
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return { markdown: out.join("\n") + "\n", sections, missed };
}

// ---------------------------------------------------------------- main

function main() {
  if (!existsSync(src)) {
    console.error(`Source text not found: ${src}\nExtract the SRD 5.2.1 PDF to plain text (one line per PDF line, pages separated by "=====PAGE N=====") and pass its path.`);
    process.exit(1);
  }
  const raw = readFileSync(src, "utf8").split(/\r?\n/);
  const toc = parseToc(raw);
  const words = buildWordSet(raw);
  mkdirSync(outDir, { recursive: true });
  const all: SectionEntry[] = [];
  for (const spec of CHAPTERS) {
    const { markdown, sections, missed } = processChapter(spec, raw, toc, words);
    writeFileSync(join(outDir, spec.file), markdown, "utf8");
    all.push(...sections);
    const h2 = sections.filter((s) => s.level === 2).length;
    const h3 = sections.filter((s) => s.level === 3).length;
    console.log(`${spec.file.padEnd(24)} ${String(markdown.length).padStart(7)} chars, ${h2} sections, ${h3} subsections${missed.length ? `, missed TOC headings: ${missed.join("; ")}` : ""}`);
  }
  const index = {
    source: "System Reference Document 5.2.1 (CC-BY-4.0), Wizards of the Coast LLC",
    chapters: CHAPTERS.map((c) => ({ title: c.title, file: c.file })),
    sections: all,
  };
  writeFileSync(join(outDir, "index.json"), JSON.stringify(index, null, 2) + "\n", "utf8");
  console.log(`${all.length} index entries -> ${join(outDir, "index.json")}`);
}

main();
