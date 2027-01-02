Skills in this directory are copied from https://github.com/mattpocock/skills (plugin mattpocock-skills v1.3.1, commit 59db609eb1e18aaf59b63284d0e52255aff0c63c), MIT licensed. See LICENSE-mattpocock-skills.

Local additions, not from upstream: `jfdi` (runs grilling, to-spec, to-tickets, implement-spec and retro unattended).

Local edits to upstream skills (re-apply after an update):

- `code-review`: step 1 saves the diff once with `scripts/review-diff.mjs`, and step 4 hands both sub-agents that folder (each reviewer printed the whole diff again and had it cut off); step 4 also gives both a time limit (a reviewer's ten-minute probe held up two PRs, #679 and #681).
- `pr`: a **Smoke labels** section (this repo's `smoke:<group>` labels) and a **Keeping it current** section (re-read the body after each push; PR bodies went stale twice in spec #320).
- `to-spec`: the opening line names the seam check as the one question to the user (upstream said both "do NOT interview" and "check with the user"); step 3 keeps the ticket split out of the spec (spec #243 carried a ticket table that `/to-tickets` then contradicted).
