# Harnica

[![npm version](https://img.shields.io/npm/v/harnica.svg)](https://www.npmjs.com/package/harnica)
[![license](https://img.shields.io/npm/l/harnica.svg)](./LICENSE)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)

**Switch between Claude and Antigravity without losing your place, notes, or progress.**

Every AI coding tool keeps its chat history locked inside its own app. When you switch mid-task from **Claude Code / Claude Desktop** to **Antigravity** (or back), the new assistant starts blind.

**Harnica** fixes that by storing your active working memory (`STATUS.md`), shared skills (`.agents/skills/`), and automatic handoff hooks right inside your project folder.

## Quick Start

Requires Node.js 20+ (zero dependencies). Run once in any project:

```bash
npx harnica init
```

That’s it. Now:
- **When you start a session** in Claude Code or Antigravity, Harnica automatically loads your latest `STATUS.md` and `git status`.
- **When you finish a turn** after editing code, Harnica gently reminds the assistant to update `STATUS.md` if it hasn't already.
- **When you switch tools**, the next assistant picks up right where you left off.

### What `npx harnica init` Sets Up

1. **`STATUS.md`** — A single, compact (<80 lines) handoff file with your current task, next steps, and last 5 session notes.
2. **`AGENTS.md` + `CLAUDE.md`** — Shared project rules (`CLAUDE.md` points to `@AGENTS.md`, no duplication).
3. **Unified Skills** — Installs `.agents/skills/harnica/SKILL.md` and symlinks `.claude/skills -> ../.agents/skills`.
4. **Automatic Hooks** — Wires `SessionStart` and `Stop` hooks in `.claude/settings.json` (Claude Code) and `.agents/hooks.json` (Antigravity).

## CLI Commands

| Command | What it does |
| :--- | :--- |
| `npx harnica init` | Set up Harnica in the current project |
| `npx harnica status` | View `STATUS.md`, git status, and line/log health |
| `npx harnica log "<note>" --harness claude` | Add a timestamped note (automatically keeps newest 5) |
| `npx harnica sync` | Verify and repair hooks, symlinks, and config |

> **Tip for instant hooks:** Install globally with `npm i -g harnica` and run `harnica init --cmd harnica`.

## Using with Claude Desktop (Chat Mode)

If you use Claude Desktop’s Chat tab (with Filesystem MCP), paste this 2-line **Project Custom Instruction**:

> At the start of every conversation, read `AGENTS.md` and `STATUS.md` in the project root. Before finishing any task that changes files or decisions, update `STATUS.md` following its format.

## Development & Tests

```bash
npm test
```

## License

MIT
