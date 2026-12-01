# Harnica

Switch seamlessly between **Claude** and **Antigravity** without losing your place, notes, or progress.

## Core Principle

Every AI harness silos chat transcripts in private local storage. Harnica keeps active working memory (`STATUS.md`), unified skills (`.agents/skills/`), and mechanical lifecycle hooks (`SessionStart` + `Stop`) inside the repository itself.

## Quick Start

Requires Node.js >= 20 (zero runtime dependencies).

```bash
# In any target project
npx harnica init

# Or from a local checkout before publishing
node /path/to/harnica/src/cli.mjs init --cmd "node /path/to/harnica/src/cli.mjs"
```

### What `harnica init` Scaffolds

1. **`AGENTS.md` + `CLAUDE.md`** — Appends a compact `<!-- harnica:start --> ... <!-- harnica:end -->` block to `AGENTS.md` and creates `CLAUDE.md` containing `@AGENTS.md` (if missing).
2. **Unified Skills** — Installs `.agents/skills/harnica/SKILL.md` and symlinks `.claude/skills -> ../.agents/skills`.
3. **Single Rolling State (`STATUS.md`)** — Creates a `<80`-line status & handoff file with a rolling 5-entry session log.
4. **Dual Lifecycle Hooks**:
   - `.claude/settings.json` (Claude Code `SessionStart` + `Stop`)
   - `.agents/hooks.json` (Antigravity `SessionStart` + `Stop`)

## CLI Commands

| Command | Description |
| :--- | :--- |
| `harnica init [--dir <path>] [--cmd <cmd>]` | Idempotently scaffold or update Harnica in a project |
| `harnica status [--dir <path>]` | Show `STATUS.md`, `git status -sb`, and line/log health |
| `harnica log "<msg>" [--harness claude\|antigravity]` | Prepend a timestamped log entry and trim to newest 5 |
| `harnica sync [--dir <path>] [--cmd <cmd>]` | Verify and repair cross-harness files, symlinks, and hooks |
| `harnica hook start --harness <claude\|antigravity>` | `SessionStart` hook handler (reads stdin JSON) |
| `harnica hook stop --harness <claude\|antigravity>` | `Stop` hook handler (enforces `STATUS.md` update when code changed) |

## Claude Desktop GUI (Chat Mode)

When using Claude Desktop's Chat tab (with Filesystem MCP instead of Claude Code hooks), add this 2-line **Project Custom Instruction**:

> *"At the start of every conversation, read `AGENTS.md` and `STATUS.md` in the project root. Before finishing any task that changes files or decisions, update `STATUS.md` following its format."*

## Testing

```bash
npm test
```
