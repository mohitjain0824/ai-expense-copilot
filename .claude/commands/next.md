---
description: Show the next pilot milestone, my manual steps and the prompt to run
---

Read `docs/pilot-plan.md` (the pilot plan) and `docs/progress.md`.
If `docs/progress.md` does not exist, create it with one unchecked line per milestone: M0, M1, M2, M3, M4, M5, M6.

Then:

1. Find the first milestone in `docs/progress.md` that is not ticked.
2. If an earlier milestone is ticked, quickly verify its "Done when" items that you can check yourself (run tests, call /api/health, count rows in MongoDB). If one fails, tell me what failed and stop.
3. Show me, in this order:
   - The milestone name and its time budget from the plan.
   - The steps I must do by hand (accounts, clicks, browser checks), numbered, in plain words, copied from the plan.
   - The milestone's Claude Code prompt from the plan, unchanged, inside a code block.
   - The milestone's "Done when" checklist.
4. Ask me: "Run this milestone now?" If I say yes, carry out that prompt yourself in this session.
5. When I say the milestone is done, tick it in `docs/progress.md` with the current time, commit and push.

Rules: never print values from `api/.env`. If `$ARGUMENTS` names a milestone (for example `M4`), show that one instead of the next unticked one.
