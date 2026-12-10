/**
 * Download the 2024 (SRD 5.2.1) English JSON files from the 5e-bits/5e-srd-api
 * monorepo, pinned to a specific commit, into data/srd/2024/.
 *
 * Idempotent: re-running overwrites the files with identical content and
 * rewrites MANIFEST.json. Usage: `npm run fetch-srd`.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SRD_COMMIT = "ef9cf6bd5b07dfe92691ea8ee32e1aa07f26e4ef"; // 5e-database-v7.10.2
const BASE = `https://raw.githubusercontent.com/5e-bits/5e-srd-api/${SRD_COMMIT}/packages/5e-database/src/2024/en`;

export const SRD_FILES = [
  "Ability-Scores", "Alignments", "Backgrounds", "Classes", "Conditions",
  "Damage-Types", "Equipment-Categories", "Equipment", "Feats", "Features",
  "Languages", "Levels", "Magic-Items", "Magic-Schools", "Monsters", "Poisons",
  "Proficiencies", "Skills", "Species", "Spells", "Subclasses", "Subspecies",
  "Traits", "Weapon-Mastery-Properties", "Weapon-Properties",
] as const;

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "..", "data", "srd", "2024");

function kebab(name: string): string {
  return name.toLowerCase();
}

async function fetchOne(name: string): Promise<{ file: string; url: string; bytes: number; records: number }> {
  const url = `${BASE}/5e-SRD-${name}.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error(`${name}: expected a JSON array`);
  // Re-serialize with stable 2-space formatting so the committed files diff cleanly.
  const body = JSON.stringify(parsed, null, 2) + "\n";
  const file = `${kebab(name)}.json`;
  await writeFile(join(outDir, file), body, "utf8");
  const bytes = Buffer.byteLength(body, "utf8");
  console.log(`${file.padEnd(34)} ${String(parsed.length).padStart(5)} records ${String(bytes).padStart(9)} bytes`);
  return { file, url, bytes, records: parsed.length };
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const results: Awaited<ReturnType<typeof fetchOne>>[] = [];
  // Fetch in small batches to be polite to raw.githubusercontent.com.
  const batch = 5;
  for (let i = 0; i < SRD_FILES.length; i += batch) {
    const slice = SRD_FILES.slice(i, i + batch);
    results.push(...(await Promise.all(slice.map(fetchOne))));
  }
  results.sort((a, b) => a.file.localeCompare(b.file));
  const total = results.reduce((n, r) => n + r.bytes, 0);
  const manifest = {
    source: "https://github.com/5e-bits/5e-srd-api",
    commit: SRD_COMMIT,
    release: "5e-database-v7.10.2",
    license: "MIT (5e-bits); content CC-BY-4.0 (SRD 5.2.1, Wizards of the Coast LLC)",
    totalBytes: total,
    files: results,
  };
  await writeFile(join(outDir, "MANIFEST.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(`\n${results.length} files, ${total} bytes total -> ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
