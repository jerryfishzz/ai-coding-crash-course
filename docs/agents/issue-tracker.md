# Issue tracker: GitHub

Issues and specs live in GitHub Issues for `jerryfishzz/ai-coding-crash-course`.

Use the `gh` CLI. Always pass `--repo jerryfishzz/ai-coding-crash-course` to issue, label, and PR commands to target the fork.

## Conventions

The commands below assume that repository flag is included.

- **Create / publish**: `gh issue create --title "..." --body-file <path>`. Write multiline bodies to a temporary file first.
- **Read / fetch a ticket**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List**: `gh issue list --state open --json number,title,body,labels,comments,assignees`; use appropriate state and label filters.
- **Update a body**: `gh issue edit <number> --body-file <path>`.
- **Parent / child**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>`. If sub-issues are unavailable, put `Part of #<parent>` at the top of the child body and add the child to a task list in the parent.
- **Blocking**: use native dependencies with `gh issue create --blocked-by <numbers> ...` or `gh issue edit <child> --add-blocked-by <blocker>`. If unavailable, put `Blocked by: #<n>, #<n>` at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/jerryfishzz/ai-coding-crash-course/issues/<number> --jq .issue_dependencies_summary.blocked_by`. For fallback body links, check each blocker's state.
- **Comment**: `gh issue comment <number> --body-file <path>`.
- **Labels**: `gh issue edit <number> --add-label "..."` or `--remove-label "..."`. Use the role mapping in `triage-labels.md`.
- **Close**: post the explanation with a separate comment, then `gh issue close <number>`. This preserves the explanation even if the issue is already closed.

## Pull requests as a triage surface

**PRs as a request surface: no.**

GitHub shares issue and PR numbers. For a bare reference such as `#42`, try `gh pr view 42`, then fall back to `gh issue view 42`.

## Wayfinding operations

Used by `/wayfinder` when installed.

- **Map**: one issue labelled `wayfinder:map`, with Notes, Decisions-so-far, and Fog sections.
- **Child ticket**: a sub-issue of the map, labelled `wayfinder:<type>`, where type is `research`, `prototype`, `grilling`, or `task`. Use the parent / child fallback above when needed.
- **Frontier**: inspect the map's children in map order; select the first open, unassigned ticket with no open blocker.
- **Claim**: `gh issue edit <number> --add-assignee @me` before starting work.
- **Resolve**: comment with the answer, close the child, then append a gist and link to the map's Decisions-so-far.
