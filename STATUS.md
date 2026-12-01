# Project Status & Handoff

> Read at session start. Update before ending any turn that modifies code, plans, or blockers.
> Keep under 80 lines (last 5 log entries only).

## Now
- **Task:** Completed all `v0.2.0` features (`handoff`, `doctor`, smart `STATUS.md` pre-fill, `--private`, `--cursor`, `init --repo`, `PreCompact`/`SessionEnd`/`ERROR` auto-snapshots)
- **State:** All 5 test suites pass (`npm test` 5/5); `README.md` and `package.json` updated; ready to push to GitHub and publish `0.2.0` to npm.
- **Blockers:** `harnica@0.2.0` needs `npm publish --access public` with browser 2FA from user's terminal.

## Next
- [ ] Push `v0.2.0` commit to `booyen/harnica` (`main`)
- [ ] User publishes `harnica@0.2.0` via `npm publish --access public`
- [ ] Optionally refresh `website` branch with the new `handoff` / `doctor` / Cursor features

## Working Context
- `main` branch: pure zero-dependency Harnica CLI + skill + tests (`npm test` 5/5).
- `website` branch: Astro static SEO landing page deployed to `https://harnica.pages.dev`.

## Recent Session Log (Max 5 — newest first)
- `2026-12-01 12:52 [antigravity]` — Built `handoff` (clipboard), `doctor`, smart `STATUS.md` pre-fill, `--private`, and `--cursor` support with full tests (`npm test` 5/5) and updated `README.md`.
- `2026-12-01 12:40 [antigravity]` — Added auto-snapshot on Antigravity `ERROR` and Claude Code `SessionEnd` (`hook end`) with tests (`npm test` 4/4); pushed to `main`.
- `2026-12-01 12:30 [antigravity]` — Added `init --repo`, `PreCompact` + token-limit auto-snapshots, friendly README, bumped to `0.2.0`, and split `website` branch (`npm test` 4/4).
- `2026-12-01 12:22 [antigravity]` — Expanded `README.md` with complete usage guide, walkthrough, `STATUS.md` structure, shared skills, and solo vs. team Git tips; pushed to GitHub.
- `2026-12-01 12:09 [antigravity]` — Built Astro static SEO landing page in `site/` and deployed to Cloudflare Pages (`https://harnica.pages.dev`); root `npm test` passes (3/3).
