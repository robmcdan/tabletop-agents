# Tabletop Agents

Local D&D (2024 rules, SRD 5.2.1) table where the seats are Claude agents.
Read docs/ARCHITECTURE.md before changing how agents, tools, or files fit
together; it is the contract the modules were built against.

## Commands

```
npm start            # web UI on http://127.0.0.1:4321
npm start -- --mock  # UI with a fake engine, no tokens spent
npm test             # vitest
npm run typecheck
npm run fetch-srd    # re-download the pinned SRD JSON
npx tsx scripts/smoke-engine.ts [agent-dm|human-dm]   # live one-beat session, spends tokens
```

## Conventions

- ESM TypeScript, strict. Local imports end in `.js`.
- Rules live in `src/rules` and are deterministic; agents never do math the
  engine can do. When a rule is in doubt, grep `data/srd/2024/rules/*.md`.
- Tool names agents see are `mcp__dnd__<name>`; the catalog is in
  docs/ARCHITECTURE.md. Ownership of per-character tools is enforced by the
  PreToolUse hook in `src/engine/engine.ts`, not by the tools.
- Prompts in `src/agents/prompts` are plain prose. Keep them specific and
  short; do not add rules that make play stiff.
- The browser UI has no build step and no dependencies.
- Content under `library/` and `data/srd` is CC-BY-4.0 SRD material or
  original; nothing from non-SRD books.
- Commits are local only. Write commit messages as a person would.
