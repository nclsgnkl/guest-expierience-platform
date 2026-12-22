---
name: code-review
description: >-
  Short review checklist: bugs, security, broken UI. Used by the `reviewer`
  subagent and `/review`.
---

# Code Review

Report only things worth fixing. No findings about docs, comments, naming or
style.

- **Bugs:** wrong logic, edge and error cases, races.
- **Security:** missing authorization, room taken from client input, sensitive
  data logged, injection, secrets, external requests.
- **Contract & data:** generated client hand-edited, edited Flyway migration.
- **Behaviour:** contradicts `docs/specs/`.
- **Tests:** important behaviour untested, or tests that can't fail.
- **UI changes:** look at a real screenshot (`run` skill, or
  `npx playwright screenshot <url> <file>`) and compare with
  `docs/design/assets/`; check nothing scrolls.

Output per finding: severity (🔴 must fix / 🟡 should fix), `file:line`,
problem, fix. Otherwise: `PASS`.
