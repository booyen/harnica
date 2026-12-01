# Project Status & Handoff

> Read at session start. Update before ending any turn that modifies code, plans, or blockers.
> Keep under 80 lines (last 5 log entries only).

## Now
- **Task:** Shipped bundled slash commands (`/handoff`, `/checkpoint`, `/harnica-status`) in `harnica@0.3.2`
- **State:** Created `skills/{handoff,checkpoint,harnica-status}/SKILL.md`, synced via `harnica init`/`sync`, updated `README.md` and tests (`npm test` 6/6); synced into this repo too.
- **Blockers:** Waiting for user to publish `harnica@0.3.2` (`npm publish --access public`).

## Next
- [ ] User publishes `harnica@0.3.2` via `npm publish --access public`
- [ ] User updates global install (`npm install -g harnica@latest`)

## Working Context
- Slash commands are canonical skills in `.agents/skills/` (symlinked at `.claude/skills`), so they work across Antigravity, Claude Code, and Codex with zero duplication.
- Named `/harnica-status` (instead of `/status`) to avoid colliding with Claude Code's built-in `/status` command.

## Recent Session Log (Max 5 — newest first)
- `2026-12-01 15:09 [antigravity]` — Added `/handoff`, `/checkpoint`, and `/harnica-status` slash command skills, synced in CLI & tests, bumped to `0.3.2` (`npm test` 6/6).
- `2026-12-01 13:33 [antigravity]` — Added `$HOME`/root guard, friendly JSON/dir/CLI error handling, non-git tip, and resilient hooks; bumped to `0.3.1` (`npm test` 6/6).
- `2026-12-01 13:01 [antigravity]` — Dogfooded `harnica init` inside this repo; `harnica doctor` passes 9/9 and `npm test` passes 5/5.
- `2026-12-01 12:52 [antigravity]` — Built `handoff` (clipboard), `doctor`, smart `STATUS.md` pre-fill, `--private`, and `--cursor` support with full tests (`npm test` 5/5) and updated `README.md`.
- `2026-12-01 12:40 [antigravity]` — Added auto-snapshot on Antigravity `ERROR` and Claude Code `SessionEnd` (`hook end`) with tests (`npm test` 4/4); pushed to `main`.
