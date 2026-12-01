# Project Status & Handoff

> Read at session start. Update before ending any turn that modifies code, plans, or blockers.
> Keep under 80 lines (last 5 log entries only).

## Now
- **Task:** Added `v0.2.0` features (`init --repo`, `PreCompact` & token-limit auto-snapshots), friendly README, and split `website` branch
- **State:** All 4 tests pass (`npm test`); splitting `site/` onto dedicated `website` branch and configuring Cloudflare Pages for `website`.
- **Blockers:** `harnica@0.2.0` needs `npm publish --access public` with browser 2FA from user's terminal.

## Next
- [ ] Push `website` branch and clean `main` branch to GitHub
- [ ] Configure Cloudflare Pages project `harnica` to use `website` branch
- [ ] User publishes `harnica@0.2.0` via `npm publish --access public`

## Working Context
- `main` branch: pure zero-dependency Harnica CLI + skill + tests (no `site/` folder).
- `website` branch: Astro static SEO landing page deployed to `https://harnica.pages.dev`.
- Tests: `npm test` (4/4 passing, including `PreCompact` and `MAX_TOKEN_BUDGET_EXCEEDED` auto-snapshots).

## Recent Session Log (Max 5 — newest first)
- `2026-12-01 12:40 [antigravity]` — Added auto-snapshot on Antigravity `ERROR` and Claude Code `SessionEnd` (`hook end`) with tests (`npm test` 4/4); pushed to `main`.
- `2026-12-01 12:30 [antigravity]` — Added `init --repo`, `PreCompact` + token-limit auto-snapshots, friendly README, bumped to `0.2.0`, and split `website` branch (`npm test` 4/4).
- `2026-12-01 12:22 [antigravity]` — Expanded `README.md` with complete usage guide, walkthrough, `STATUS.md` structure, shared skills, and solo vs. team Git tips; pushed to GitHub.
- `2026-12-01 12:09 [antigravity]` — Built Astro static SEO landing page in `site/` and deployed to Cloudflare Pages (`https://harnica.pages.dev`); root `npm test` passes (3/3).
- `2026-12-01 12:01 [antigravity]` — Refined description, expanded npm/GitHub keywords, polished `README.md` with badges, and added `.github/FUNDING.yml` template.
