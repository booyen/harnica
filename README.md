# Harnica

[![npm version](https://img.shields.io/npm/v/harnica.svg)](https://www.npmjs.com/package/harnica)
[![website](https://img.shields.io/badge/website-harnica.pages.dev-c85a32.svg)](https://harnica.pages.dev)
[![license](https://img.shields.io/npm/l/harnica.svg)](./LICENSE)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)

**Switch between Claude and Antigravity without losing your place, notes, or progress.**

Ever start building a feature in **Claude Code** or **Claude Desktop**, switch over to **Antigravity** (or hit a usage limit and switch tools), and have to re-explain everything from scratch?

**Harnica** fixes that in one command. Instead of leaving your progress trapped inside private chat histories, Harnica keeps a tiny, tidy handoff file (`STATUS.md`), shared skills, and automatic hooks right inside your project folder—so every AI assistant picks up exactly where the last one stopped.

---

## Quick Start

Requires Node.js 20+ (zero external dependencies).

### 1. Set up a local project (takes 2 seconds)
```bash
cd /path/to/your-project
npx harnica init
```

### 2. Set up a remote GitHub repo without cloning it locally
If a project only lives on GitHub and you don't want to keep a local copy, Harnica can open a ready-to-merge Pull Request for you (requires [GitHub CLI `gh`](https://cli.github.com/)):
```bash
npx harnica init --repo your-username/your-repo
```

### 3. Install globally for instant hooks (recommended)
```bash
npm install -g harnica
cd /path/to/your-project
harnica init --cmd harnica
```

---

## Safe for Existing & Older Projects

Already have a big codebase with your own `AGENTS.md`, `CLAUDE.md`, `.claude/settings.json`, or `.agents/hooks.json`? **Harnica will never overwrite your work:**
- **`AGENTS.md`**: Only appends a small `<!-- harnica:start --> ... <!-- harnica:end -->` block at the bottom (and updates only that block if you re-run `init`).
- **`CLAUDE.md` & `STATUS.md`**: Only created if they don't already exist.
- **`.claude/settings.json` & `.agents/hooks.json`**: Safely merges Harnica's hooks alongside your existing settings and hooks.
- **`.claude/skills`**: Symlinks to `../.agents/skills`, or leaves it untouched if you already have a real folder there.

---

## How It Works Day to Day

1. **You start a session** in Claude Code or Antigravity → Harnica's `SessionStart` hook automatically loads `STATUS.md` and `git status -sb` so the assistant immediately knows what you're working on.
2. **You edit code and finish a turn** → Harnica's `Stop` hook checks if `STATUS.md` was updated in the last 3 minutes. If not, it gently reminds the assistant to update `STATUS.md` before ending its turn.
3. **You switch tools mid-task** → Open the same folder in the other assistant and keep going with zero re-explaining.

---

## What Happens When Tokens or Sessions Run Out?

Neither Claude Code nor Antigravity exposes your subscription rate-limit meter to local scripts, so Harnica protects you with **two layers of safety**:

1. **Every-turn checkpointing (`Stop` hook):** Because Harnica updates `STATUS.md` at the end of *every* turn that changes code, your handoff is already up to date even if you hit a sudden usage cap mid-session.
2. **Automatic emergency snapshots (zero AI tokens used):**
   - **Claude Code (`PreCompact` + `SessionEnd` hooks):** Right before context compaction—or when you exit Claude Code after hitting a 5-hour/weekly usage cap—Harnica automatically writes an `[auto-snapshot]` entry to `STATUS.md` listing your uncommitted files.
   - **Antigravity (`MAX_TOKEN_BUDGET_EXCEEDED`, `MAX_INVOCATIONS`, `ERROR`):** If a run hits its token limit, step limit, or aborts with a quota/API error before updating `STATUS.md`, Harnica automatically writes an `[auto-snapshot]` entry with your modified files before exiting.

---

## Working on Remote or Cloud-Only Repos

- **Multiple machines / Codespaces / cloud workspaces:** Commit & push `STATUS.md`, `AGENTS.md`, `CLAUDE.md`, `.agents/`, and `.claude/`. Every environment that clones or pulls the repo gets Harnica automatically—just `git push` before switching machines.
- **Browser-only chats (Claude.ai / Claude Desktop Chat tab):** Local CLI hooks don't run in browser-only mode, **but the memory still works** because `STATUS.md` lives in the repo. Paste this 2-line **Project Custom Instruction**:
  > At the start of every conversation, read `AGENTS.md` and `STATUS.md` in the project root. Before finishing any task that changes files or decisions, update `STATUS.md` following its format.

---

## Auto-Setup for Every New Project on Your Device

Once you install globally (`npm install -g harnica`), you can make starting new projects effortless with a tiny shell helper in `~/.zshrc` or `~/.bashrc`:

```bash
newproj() {
  mkdir -p "$1" && cd "$1" && git init && harnica init --cmd harnica
}
```
Now running `newproj my-next-app` creates the folder, initializes Git, and wires up Harnica automatically.

---

## Shared Skills (Write Once, Use Everywhere)

Because Harnica symlinks `.claude/skills -> ../.agents/skills`, any project skill you save at:
```text
.agents/skills/<skill-name>/SKILL.md
```
is discovered automatically by **both Antigravity and Claude Code** with zero duplication.

---

## CLI Commands

| Command | What it does |
| :--- | :--- |
| `harnica init [--dir <path>] [--cmd <cmd>]` | Safely set up or update Harnica in a local project |
| `harnica init --repo <owner/name>` | Open a PR adding Harnica to a remote GitHub repo |
| `harnica status [--dir <path>]` | Show `STATUS.md`, `git status -sb`, and line/log health |
| `harnica log "<note>" --harness claude\|antigravity` | Add a timestamped note (automatically keeps newest 5) |
| `harnica sync [--dir <path>] [--cmd <cmd>]` | Verify and repair hooks, symlinks, and config |

### Solo vs. Team Repos
- **Solo projects:** Commit `STATUS.md` so your handoff travels across devices.
- **Team repos (personal handoffs):** Add `STATUS.md` to `.git/info/exclude` (local-only ignore) so it stays private on your machine without showing up in team PRs.

---

## Development & Tests

```bash
npm test
```

*(The Astro SEO landing page lives on the [`website`](https://github.com/booyen/harnica/tree/website) branch and deploys to [harnica.pages.dev](https://harnica.pages.dev).)*

## License

MIT
