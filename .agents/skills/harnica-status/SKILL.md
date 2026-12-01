---
name: harnica-status
description: >-
  Show a concise project status report combining STATUS.md, git status, active
  blockers, and Harnica health checks without modifying any files.
---

# /harnica-status — Project Status Overview

Use this workflow to orient quickly at the start or middle of a session.

## Steps

1. Read `STATUS.md` in the project root.
2. Run `git status -sb` (or `harnica status` if available).
3. Report concisely in 4 bullets:
   - **Current Task & State**
   - **Active Blockers** (or "None")
   - **Uncommitted Files** (from `git status -sb`)
   - **Immediate Next Step** (top unchecked item from `## Next`)
4. Do not modify any files unless the user asks.
