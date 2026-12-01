# Project Status & Handoff

> Read at session start. Update before ending any turn that modifies code, plans, or blockers.
> Keep under 80 lines (last 5 log entries only).

## Now
- **Task:** Ready to publish `harnica@0.3.1` with safety guards and clean error handling
- **State:** Added `$HOME`/root init guard (`--force` override), missing-dir validation, friendly JSON parse errors, non-git tip, resilient hook error handling, and clearer `doctor` symlink diagnostics; `npm test` passes (6/6) and pushed to `main`.
- **Blockers:** Waiting for user to run `npm publish --access public` for `0.3.1`.

## Next
- [ ] User publishes `harnica@0.3.1` via `npm publish --access public`
- [ ] User updates global install (`npm install -g harnica@latest`) after publish

## Working Context
- `main` branch: pure zero-dependency Harnica CLI + skill + tests (`npm test` 6/6, `harnica doctor` 9/9).
- `website` branch: Astro static SEO landing page deployed to `https://harnica.pages.dev`.

## Recent Session Log (Max 5 — newest first)
- `2026-12-01 13:33 [antigravity]` — Added `$HOME`/root guard, friendly JSON/dir/CLI error handling, non-git tip, and resilient hooks; bumped to `0.3.1` (`npm test` 6/6).
- `2026-12-01 13:01 [antigravity]` — Dogfooded `harnica init` inside this repo; `harnica doctor` passes 9/9 and `npm test` passes 5/5.
- `2026-12-01 12:52 [antigravity]` — Built `handoff` (clipboard), `doctor`, smart `STATUS.md` pre-fill, `--private`, and `--cursor` support with full tests (`npm test` 5/5) and updated `README.md`.
- `2026-12-01 12:40 [antigravity]` — Added auto-snapshot on Antigravity `ERROR` and Claude Code `SessionEnd` (`hook end`) with tests (`npm test` 4/4); pushed to `main`.
- `2026-12-01 12:30 [antigravity]` — Added `init --repo`, `PreCompact` + token-limit auto-snapshots, friendly README, bumped to `0.2.0`, and split `website` branch (`npm test` 4/4).
