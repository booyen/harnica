---
name: handoff
description: >-
  Prepare a clean cross-harness handoff by updating STATUS.md (<80 lines, max 5
  log entries) and summarizing the exact next steps for Claude, Antigravity,
  Cursor, or Codex.
---

# /handoff — Prepare Cross-Harness Handoff

Use this workflow when you are about to switch AI tools (e.g., Claude Code ↔ Antigravity) or pause work for later.

## Steps

1. Run `git status -sb` and `git diff --stat` to inspect all uncommitted changes.
2. Read `STATUS.md` in the project root.
3. Update `STATUS.md` following these rules:
   - **`## Now`**: Current task, exact state (what is done vs. pending, uncommitted files, running dev server/ports), and any blockers.
   - **`## Next`**: Concrete ordered checkbox steps for the next assistant.
   - **`## Working Context`**: Key file paths and dead ends already tried so the next assistant does not repeat them.
   - **`## Recent Session Log (Max 5 — newest first)`**: Prepend one line (`- \`YYYY-MM-DD HH:MM [antigravity|claude]\` — <what changed + verification state>`) and drop entries beyond the 5 newest.
   - Keep the entire file strictly **under 80 lines** and never include secrets or `.env` values.
4. Reply with a short 3-line handoff summary confirming `STATUS.md` is updated and what the next assistant should do first.
