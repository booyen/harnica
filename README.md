# Harnica

[![npm version](https://img.shields.io/npm/v/harnica.svg)](https://www.npmjs.com/package/harnica)
[![website](https://img.shields.io/badge/website-harnica.pages.dev-c85a32.svg)](https://harnica.pages.dev)
[![license](https://img.shields.io/npm/l/harnica.svg)](./LICENSE)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)

**Switch between Claude and Antigravity without losing your place, notes, or progress.**

Every AI coding tool keeps its chat history locked inside its own app. When you switch mid-task from **Claude Code / Claude Desktop** to **Antigravity** (or back), the new assistant starts blind.

**Harnica** moves working memory out of private chat history and into your project folder using four lightweight pieces:
1. **`STATUS.md`** — one short (<80 lines) handoff file with what is happening *right now*.
2. **`AGENTS.md` + `CLAUDE.md`** — shared project rules (`CLAUDE.md` points to `@AGENTS.md`, zero duplication).
3. **`.agents/skills/`** (symlinked to **`.claude/skills`**) — one skills directory read by both Antigravity and Claude Code.
4. **Automatic lifecycle hooks** (`.claude/settings.json` + `.agents/hooks.json`) — both tools automatically read `STATUS.md` on startup and remind themselves to update it before finishing.

---

## Quick Start

Requires Node.js 20+ (zero runtime dependencies).

### Option A: Zero-install (easiest)
```bash
cd /path/to/your-project
npx harnica init
```

### Option B: Faster hooks (recommended for daily use)
Installing globally removes the 1–2 second `npx` startup overhead on every hook:
```bash
npm install -g harnica
cd /path/to/your-project
harnica init --cmd harnica
```

### What `harnica init` Sets Up (Safely, Non-Destructively)

```text
your-project/
├── AGENTS.md                        # Appends a compact Harnica block
├── CLAUDE.md                        # Created with "@AGENTS.md" (if missing)
├── STATUS.md                        # Created from template (if missing)
├── .agents/
│   ├── hooks.json                   # Antigravity SessionStart + Stop hooks
│   └── skills/
│       └── harnica/SKILL.md         # Teaches agents how to use STATUS.md
└── .claude/
    ├── settings.json                # Claude Code SessionStart + Stop hooks
    └── skills -> ../.agents/skills  # Symlink (zero duplication)
```

---

## Day-to-Day Walkthrough (Claude Code ↔ Antigravity)

1. **Start in Claude Code:**
   - The `SessionStart` hook automatically feeds `STATUS.md` + `git status -sb` into the session.
   - You write code, run tests, and pause mid-feature.
   - If files changed and `STATUS.md` has not been updated in the last 3 minutes, the `Stop` hook blocks Claude from ending the turn (exit code `2`) until it updates `STATUS.md`.
2. **Switch to Antigravity mid-task:**
   - Open the exact same folder in Antigravity.
   - Antigravity's `SessionStart` hook automatically injects Claude's updated `STATUS.md` + `git status -sb`.
   - You continue right where you left off with zero re-explaining. When Antigravity finishes editing code, its `Stop` hook enforces the same `STATUS.md` update.

---

## How `STATUS.md` Is Structured

```markdown
## Now
- **Task:** Implementing JWT login & refresh middleware
- **State:** Login endpoint works (`src/auth.js`); refresh endpoint pending. Dev server on :3000.
- **Blockers:** None

## Next
- [ ] Add refresh token rotation in `src/auth.js`
- [ ] Run `npm test` and verify expiry edge case

## Working Context
- Tried storing refresh tokens in localStorage — switched to HttpOnly cookies instead.
- Key files: `src/auth.js`, `test/auth.test.js`

## Recent Session Log (Max 5 — newest first)
- `2026-12-01 12:15 [claude]` — Added login route + unit tests; refresh rotation next.
```

**Two rules to keep handoffs crisp:**
- Keep `STATUS.md` strictly **under 80 lines**.
- Keep only the **5 newest log entries** (permanent history stays in Git commits or `DECISIONS.md`).

---

## Shared Skills Across Both Harnesses

Because Harnica symlinks `.claude/skills -> ../.agents/skills`, any new project skill you place in:
```text
.agents/skills/<skill-name>/SKILL.md
```
is automatically discovered by **both Antigravity and Claude Code** with zero copying. Include YAML frontmatter with `name` matching the folder name and a `description`:

```markdown
---
name: deploy-staging
description: Deploys this app to staging and verifies health checks.
---
```

---

## Using with Claude Desktop (GUI Chat Mode)

Claude Desktop's Chat tab does not execute `.claude/settings.json` hooks. If you use Claude Desktop with Filesystem MCP on the same project folder, paste this 2-line **Project Custom Instruction**:

> At the start of every conversation, read `AGENTS.md` and `STATUS.md` in the project root. Before finishing any task that changes files or decisions, update `STATUS.md` following its format.

---

## CLI Commands

| Command | What it does |
| :--- | :--- |
| `harnica init [--dir <path>] [--cmd <cmd>]` | Idempotently scaffold or update Harnica in a project |
| `harnica status [--dir <path>]` | Show `STATUS.md`, `git status -sb`, and line/log budget health |
| `harnica log "<note>" --harness claude\|antigravity` | Prepend a timestamped log entry and trim to the 5 newest |
| `harnica sync [--dir <path>] [--cmd <cmd>]` | Verify and repair drifted hooks, symlinks, and `AGENTS.md` block |

### Solo vs. Team Repos
- **Solo projects:** Commit `STATUS.md` to Git so you can switch machines seamlessly too.
- **Team repos (personal handoffs):** Add `STATUS.md` to `.git/info/exclude` (local-only ignore) so it stays on your machine without appearing in team PRs.

---

## Development & Tests

```bash
npm test
```

## License

MIT
