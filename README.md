# Harnica

[![npm version](https://img.shields.io/npm/v/harnica.svg)](https://www.npmjs.com/package/harnica)
[![website](https://img.shields.io/badge/website-harnica.pages.dev-c85a32.svg)](https://harnica.pages.dev)
[![license](https://img.shields.io/npm/l/harnica.svg)](./LICENSE)
[![zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](./package.json)

**Switch between Claude, Antigravity, Cursor, and Codex without losing your place, notes, or progress.**

Ever start building a feature in **Claude Code** or **Claude Desktop**, switch over to **Antigravity** or **Cursor** (or hit a usage limit and switch tools), and have to re-explain everything from scratch?

**Harnica** fixes that in one command. Instead of leaving your progress trapped inside private chat histories, Harnica keeps a tiny, tidy handoff file (`STATUS.md`), shared skills, and automatic hooks right inside your project folder—so every AI assistant picks up exactly where the last one stopped.

---

## Quick Start

Requires Node.js 20+ (zero external dependencies).

### 1. Set up a local project (takes 2 seconds)
```bash
cd /path/to/your-project
npx harnica init
```
*(When run in an existing Git repo, Harnica automatically pre-fills `STATUS.md` with your current branch, latest commit, and any uncommitted files—no blank placeholders.)*

### 2. Set up a team repo privately (keep `STATUS.md` out of PRs)
```bash
npx harnica init --private
```
Adds `STATUS.md` to `.git/info/exclude` (local-only Git ignore) so your personal handoffs never show up in shared team commits.

### 3. Set up a remote GitHub repo without cloning it locally
Opens a ready-to-merge Pull Request adding Harnica to any GitHub repo (requires [GitHub CLI `gh`](https://cli.github.com/)):
```bash
npx harnica init --repo your-username/your-repo
```

### 4. Install globally for instant hooks (recommended)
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
3. **You switch tools mid-task** → Open the same folder in Antigravity, Claude Code, Cursor, or Codex and keep going with zero re-explaining.
4. **Switching to a web AI chat (Claude.ai, ChatGPT, Gemini)?** Run `harnica handoff` to copy `STATUS.md` + `git status` + `git diff --stat` straight to your clipboard and paste it in one click.

---

## Works Across Multiple AI Tools

- **Claude Code:** Automatic `SessionStart`, `Stop`, `PreCompact`, and `SessionEnd` hooks via `.claude/settings.json`, plus `.claude/skills` symlink.
- **Antigravity:** Automatic `SessionStart` and `Stop` hooks via `.agents/hooks.json`, plus `.agents/skills/` and `AGENTS.md`.
- **OpenAI Codex:** Natively reads `AGENTS.md` and `.agents/skills/` out of the box.
- **Cursor:** Automatically writes `.cursor/rules/harnica.mdc` if `.cursor/` exists in your repo (or pass `--cursor` to `harnica init`).
- **Claude Desktop (Chat Mode):** Paste this 2-line **Project Custom Instruction**:
  > At the start of every conversation, read `AGENTS.md` and `STATUS.md` in the project root. Before finishing any task that changes files or decisions, update `STATUS.md` following its format.

---

## What Happens When Tokens or Sessions Run Out?

Neither Claude Code nor Antigravity exposes your subscription rate-limit meter to local scripts, so Harnica protects you with **two layers of safety**:

1. **Every-turn checkpointing (`Stop` hook):** Because Harnica updates `STATUS.md` at the end of *every* turn that changes code, your handoff is already up to date even if you hit a sudden usage cap mid-session.
2. **Automatic emergency snapshots (zero AI tokens used):**
   - **Claude Code (`PreCompact` + `SessionEnd` hooks):** Right before context compaction—or when you exit Claude Code after hitting a 5-hour/weekly usage cap—Harnica automatically writes an `[auto-snapshot]` entry to `STATUS.md` listing your uncommitted files.
   - **Antigravity (`MAX_TOKEN_BUDGET_EXCEEDED`, `MAX_INVOCATIONS`, `ERROR`):** If a run hits its token limit, step limit, or aborts with a quota/API error before updating `STATUS.md`, Harnica automatically writes an `[auto-snapshot]` entry with your modified files before exiting.

---

## Auto-Setup for Every New Project on Your Device

Once you install globally (`npm install -g harnica`), add this tiny shell helper to `~/.zshrc` or `~/.bashrc`:

```bash
newproj() {
  mkdir -p "$1" && cd "$1" && git init && harnica init --cmd harnica
}
```
Now running `newproj my-next-app` creates the folder, initializes Git, and wires up Harnica automatically.

---

## Slash Commands (Claude Code, Antigravity & Codex)

`harnica init` automatically installs 3 ready-to-use slash commands in `.agents/skills/` (symlinked at `.claude/skills`):

| Command | What it does |
| :--- | :--- |
| **`/handoff`** | Updates `STATUS.md` cleanly and summarizes the exact next steps before you switch tools |
| **`/checkpoint`** | Quick mid-task save to `STATUS.md` (great right before a usage cap or risky refactor) |
| **`/harnica-status`** | Shows a 4-bullet status report (task, blockers, uncommitted files, next step) without editing files |

---

## Shared Skills (Write Once, Use Everywhere)

Because Harnica symlinks `.claude/skills -> ../.agents/skills`, any project skill you save at:
```text
.agents/skills/<skill-name>/SKILL.md
```
is discovered automatically by **Antigravity, Claude Code, and Codex** with zero duplication.

---

## CLI Commands

| Command | What it does |
| :--- | :--- |
| `harnica init [--dir <path>] [--cmd <cmd>] [--private] [--cursor]` | Safely set up or update Harnica in a local project |
| `harnica init --repo <owner/name>` | Open a PR adding Harnica to a remote GitHub repo |
| `harnica handoff [--no-copy]` | Print & copy a ready-to-paste handoff prompt to your clipboard |
| `harnica doctor` | Run a `✓` / `✗` check on Node, Git, hooks, symlinks, and `STATUS.md` |
| `harnica status` | Show `STATUS.md`, `git status -sb`, and line/log health |
| `harnica log "<note>" --harness claude\|antigravity` | Add a timestamped note (automatically keeps newest 5) |
| `harnica sync` | Verify and repair drifted hooks, symlinks, and config |

---

## Development & Tests

```bash
npm test
```

*(The Astro SEO landing page lives on the [`website`](https://github.com/booyen/harnica/tree/website) branch and deploys to [harnica.pages.dev](https://harnica.pages.dev).)*

## License

MIT
