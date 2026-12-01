---
name: harnica
description: >-
  Cross-harness working memory and handoff protocol between Claude Code,
  Claude Desktop, and Antigravity. Use at session start to orient from
  STATUS.md and before finishing any turn that changes code, plans, or blockers.
---

# Harnica — Cross-Harness Continuity Skill

Every AI harness silos chat transcripts in private local storage. Harnica keeps active working memory in the repository itself so any agent (Claude Code, Claude Desktop, or Antigravity) can resume mid-task without losing context.

## Core Rules

1. **Single source of active state:** Use `STATUS.md` in the repository root. Never maintain a separate `TODO.md` alongside it.
2. **Hard size budget:** Keep `STATUS.md` strictly **under 80 lines** and retain only the **5 newest entries** under `## Recent Session Log`. Permanent architectural decisions belong in Git history or `DECISIONS.md`.
3. **Update before handoff:** Before ending any turn that modifies code, plans, or blockers, update `STATUS.md` so the next harness starts with full context.

## Session Start Workflow

1. Read `STATUS.md` in the project root (if not already injected by the `SessionStart` hook).
2. Run `git status -sb` (or `harnica status`) to verify uncommitted files match `## Now -> State`.
3. Continue directly from `## Now` and `## Next` without re-asking settled questions.

## Updating `STATUS.md`

Follow the canonical structure in [references/status-template.md](references/status-template.md):

- **`## Now`**: Current task, concrete state (written vs pending, uncommitted files, running servers/URLs), and any active blockers.
- **`## Next`**: Ordered checkbox list of the immediate next concrete steps.
- **`## Working Context`**: Ephemeral scratch notes, key file paths, and dead ends already tried so the next agent does not repeat them.
- **`## Recent Session Log (Max 5 — newest first)`**: Prepend one line per meaningful turn using:
  ```markdown
  - `YYYY-MM-DD HH:MM [antigravity|claude]` — <what changed + verification state>
  ```
  Drop entries beyond the 5 newest. You can also append via CLI:
  ```bash
  harnica log "Implemented auth middleware; unit tests pass" --harness antigravity
  ```

## Stop Hook Behavior

If code files changed since `HEAD` and `STATUS.md` has not been updated within the last 3 minutes, the `Stop` hook will ask you to update `STATUS.md` before finishing. Update `STATUS.md` concisely (staying under 80 lines) and then conclude your turn.
