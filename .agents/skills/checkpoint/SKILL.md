---
name: checkpoint
description: >-
  Quickly save current progress and uncommitted changes to STATUS.md mid-task
  (ideal before hitting a 5-hour/weekly usage cap or starting a risky refactor).
---

# /checkpoint — Quick Mid-Task Save

Use this workflow to quickly record your current progress in `STATUS.md` without ending your workflow.

## Steps

1. Run `git status -sb` to see modified/untracked files.
2. Update `## Now` and prepend a single timestamped line under `## Recent Session Log` in `STATUS.md` (keeping it strictly under 80 lines and at most 5 log entries).
3. Do not ask follow-up questions — confirm the checkpoint in one sentence and keep going.
