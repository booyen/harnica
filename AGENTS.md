# Harnica Agent Rules

Harnica is a zero-dependency Node.js (>= 20) cross-harness continuity skill and CLI for Claude Code, Claude Desktop, and Antigravity.

## Repository Conventions

- Keep runtime dependencies strictly at **zero** (plain Node.js >= 20 built-ins only, ES modules `.mjs`).
- Keep `STATUS.md` strictly under 80 lines with at most 5 entries in `## Recent Session Log`.
- Run `npm test` after any change to `src/` or `skills/`.
- Preserve compatibility with both Claude Code (`.claude/settings.json`, exit-code `2` Stop hook) and Antigravity (`.agents/hooks.json`, JSON `injectSteps` / `decision: "continue"`).

<!-- harnica:start -->
## Cross-Harness Continuity (Harnica)

- Read `STATUS.md` at session start before asking questions or repeating prior work.
- Before ending any turn that modifies code, plans, or blockers, update `STATUS.md`.
- Keep `STATUS.md` under 80 lines with at most 5 entries in `## Recent Session Log` (newest first).
- Canonical skills live in `.agents/skills/<name>/SKILL.md` (symlinked at `.claude/skills`).
<!-- harnica:end -->
