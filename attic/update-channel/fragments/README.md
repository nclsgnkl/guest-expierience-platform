# `fragments/`

Each file in this directory is **byte-faithful removed text** — an exact
excerpt cut from a file that itself stays in the active build (so the file
could not simply be moved whole). Every fragment file's own header states:

- the file it was cut from (its repository-relative path), and
- where in that file the text belongs (a line range, a marker, or "insert
  after X" — whichever is unambiguous once the fragment is pasted back).

`attic/update-channel/RESTORE.md` indexes every fragment here and says what
to do with it. Restoring a fragment is paste-and-adjust against the file's
current state, not reconstruction from memory — that is the entire reason
this directory exists instead of inlining the text into `RESTORE.md` itself.
