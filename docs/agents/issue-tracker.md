# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations locally; cloud sessions use the GitHub MCP tools (see the end of **Conventions**), because `gh` is unauthenticated there.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Ticket bodies: one copy.** Where `gh` can write (local sessions), write each ticket body to a scratchpad file and publish it with `gh issue create --body-file <file>`: the file is the implementer's copy. With the MCP tools the body is typed into the call, so a file would mean writing every body twice: post the issue and treat it as the single copy. `/implement-spec` writes the scratchpad files from the issues when it starts (`docs/agents/implementing.md`, **Frontier**).
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (open blockers only; 0 means startable). `gh issue view <n> --json blockedBy` also lists closed blockers, so filter it: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: post the explanation with `gh issue comment <number> --body "..."`, then `gh issue close <number>`. On an already-closed issue, `gh issue close --comment` drops the comment and still exits 0.
- **After merging a PR**: GitHub closes the PR's `closingIssuesReferences` (`gh pr view <n> --json closingIssuesReferences`) on its own, but asynchronously, over a minute or so for a long list. Re-list open issues after that, and close by hand only finished issues missing from that list. Check again ten minutes later: after PR #241 six closed issues were open again within seven minutes, cause unknown. An issue reopened with no comment is finished work, not new work: comment and close it. Remove `merged-in-branch` from every issue the PR closed (`docs/agents/triage-labels.md`). For state and label checks across many issues, call `list_issues` with `fields` (number, state, labels); `get_sub_issues` returns every ticket body (240 KB for spec #320).

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone. This repo is `MrCull/shipping-container-sims`.

**GitHub MCP tools** (`issue_write`, `issue_read`, `list_issues`, `search_issues`, `add_issue_comment`; `issue_write` with `parent_issue_number` creates a sub-issue): prefer them in Claude Code cloud sessions. The MCP server can fail to connect in any session, local or cloud (e.g. "Authorization header is badly formatted"); then use `gh` as above, or `gh api repos/MrCull/shipping-container-sims/issues/<n>` where only the API works. Neither can set native issue dependencies, so tickets created there record blockers as a `## Blocked by` section listing the blocking issues; treat that section as authoritative alongside any native dependencies.

File issues only into the user's own repo. Never file into `mattpocock/skills` (the repo these skills come from) unless the user owns it. In a fork, `gh` can default to the upstream parent, so before the first `gh issue create` of a session, check the target with `gh repo view --json nameWithOwner` and confirm it with the user if it is not their repo.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number>`, then `gh pr view <number> --comments` (off a TTY, `--comments` prints only the comments, not the body), and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When `/to-tickets` splits a spec

An implementer reads its ticket, not the spec, so a ticket body carries everything from the spec that binds it:

- **Spec-wide limits become acceptance criteria.** Copy every test budget, smoke spec count and similar cap into each ticket it binds, as a checkbox. Spec #374 allowed exactly three Yardshift smoke specs; #390's ticket did not say so, its implementer added a fourth, and #391 had to fold it back.
- **Shared interfaces get one owner.** When two tickets that can run in parallel meet at one action, type or event, name one ticket its owner. Either the other ticket is blocked by it, or both state the contract (name, shape, behaviour) so each builds to it. #386 (the undo engine action) and #387 (the U key) ran in parallel with neither; #387 stubbed "Undo is not available yet" and #386 needed an extra round to wire the stub up.
- **Every user story and decision has an owner.** Before publishing, map each user story and each Implementation Decisions bullet of the spec to the ticket that delivers it, and give any unowned one a ticket or a criterion on an existing one. In #374 the renderer decisions (contact shadows, corrugation, harbour backdrop) and two stories (heavy marker, bonus glint) sat in no ticket, so nine implementers skipped them and code review found them at the end. Show the map to the user with the breakdown.
- **Implementers never touch GitHub.** Anything a ticket wants posted (a KPI comparison, a measured figure, a screenshot link) reads "in the implementer's report". Labels and issue comments are orchestrator steps (`docs/agents/implementing.md`, step 3).
- **Figures come from the run summary.** A ticket asks only for figures `tt:run` or the KPIs report, or adds the figure there first (`.claude/skills/to-spec/SKILL.md`, Testing Decisions).
- **A default flip gets its own ticket.** A change that moves every golden (a new default) is a ticket of its own, blocked by the tickets whose behaviour it turns on. Spec #443's #446 held both its option and the flip to it, so it ran as two slices with a partial merge between them.
- **The last ticket** is "Run the browser smoke suite and fix regressions", blocked by all the others (template: issue #133).

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: list the map's open children (`gh issue list --state open`, scoped to the map's sub-issues / task list), drop any with an open blocker (see **Count open blockers**, or an open issue in the `Blocked by` line) or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.

## Large tool results

To get a spec and its tickets into scratchpad files, prefer `node scripts/fetch-issues.mjs <scratchpad-dir> <spec> [<ticket>...]`: it searches with `gh api -X GET search/issues` (allowed in cloud sessions), writes `spec-<n>.md` and `ticket-<n>.md`, and prints only one summary line per ticket with its `## Blocked by` issues; with only the spec number it finds the tickets whose `## Parent` section names the spec (`node --test scripts/test-fetch-issues.mjs`).

`list_issues` and `issue_read` with `get_sub_issues` can return more than fits in context. `issue_read` has no `minimal_output` option, so `get_sub_issues` always returns every body and is saved to a file: split it with `node scripts/tickets-from-sub-issues.mjs <saved-result.json> <scratchpad-dir>` (one `ticket-<n>.md` per ticket, one summary line each with its `## Blocked by` issues) rather than calling the tool again. For `list_issues`, pass `fields` and a small page size.

`issue_read` with `get` returns the whole body (a spec is about 30 KB). To check that tickets are attached to a spec, or any other fact that is not in the body, use `get` (its `sub_issues_summary`) or `list_issues` with `fields`.

Fact-finding over many issues (status against the code, which PR closed what) goes to a subagent on a small model (`model: "haiku"`): the default model spent about 120k tokens on eight issues.
