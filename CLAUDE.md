# Guest Experience Platform

In-property guest screen (welcome, house info, surroundings, services), one
self-hosted instance per building. Angular frontend in `frontend/` (zoneless,
signals, plain CSS), Java/Quarkus backend in `backend/`. Stack rules live in
`frontend/CLAUDE.md` and `backend/CLAUDE.md`.

## Rules

- **On premises; the core runs without internet.** No CDN, web fonts, telemetry
  or remote images; everything ships in the build. Modules may call external
  APIs, from the server, and must cope with being offline.
- **No inbound access from outside.** The box only opens outgoing connections:
  no webhooks, tunnels or port forwarding.
- **The LAN is untrusted.** Every endpoint is reachable by guests. The room is
  derived only from the authenticated device token, never from a parameter. The
  one exception is the manager's preview, whose own short-lived token names it.
- **Never log guest-sensitive data** (door, key-box, alarm codes, WiFi
  passwords, tokens), in any profile.
- **Property content and branding are configuration, never code.**
- **Ask before** adding a dependency, changing infrastructure, or deciding
  business behaviour nobody specified. Don't ask about wording of docs.
- Work on a feature branch, not on `main`. On a feature branch, commit and push
  without asking, up to the pull request; merging is the owner's.

## Tests and docs

- Test behaviour and failure cases that can really happen. No tests for pixels
  or code structure.
- **Each fact lives in one place.** Don't write down what the code or git
  already says. No handoffs, review reports, registries or change histories.
- `docs/specs/<feature>.md` describes business behaviour (German, about 50
  lines at most). Change behaviour → replace the sentence, don't append.
- Code comments only for what the code can't say. Old comments mentioning a
  "constitution", `REQ-…` or `docs/features/` point to documents that now only
  exist in git history; drop such references when you edit the line's file.

## Workflow

`claude --agent lead` for the plan → build → review pipeline; a plain `claude`
session is fine for everything else.

## Reference

- `docs/specs/`
- `docs/design/tokens.md`, `docs/design/screens*/` — UI spec (`tokens.md` wins
  over `design-sheet.md`). Never query Figma directly; only `/design-import`,
  run by the user, may.
- `docs/backend/` — read only when the task touches it.
