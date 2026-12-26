# TaskCone

Project-scoped hierarchical task tracking for [OpenCode](https://opencode.ai), with agent tools and a desktop panel for Rune / OpenCode Desktop.

Instead of a session-local todo list that a single model call can rewrite, TaskCone keeps one task tree per project in `.opencode/tasks.json`. All sessions and tabs of the project see the same tree, and the agent works with explicit `task_*` tools instead of replacing the whole list. The tree is shared, while active work is bound to sessions: each session has its own current task pointer and tasks carry the session that created or claimed them.

## Features

- **Project task tree**: one `.opencode/tasks.json` per project, shared by all sessions and tabs.
- **Hierarchical tasks**: root tasks with nested subtasks, statuses, archive, and per-session current-task pointers.
- **Session-aware ownership**: tasks created or started by a session or its subagent are bound to it, each session follows its own current path, and the panel marks tasks relative to the open session with compact ownership symbols: `■` this, `◆` this(subagent), `□` other, `◇` other(subagent), `–` shared.
- **Explicit agent API**: `task_new`, `task_add`, `task_edit`, `task_delete`, `task_spec`, status transitions, archive/unarchive, and `task_list`.
- **Mandatory tracking rules**: the plugin injects instructions into every prompt and asks the agent to update tasks as it works.
- **Rune / OpenCode Desktop panel**: layout B with the session's current path, focused root subtree, other roots, and archive. Rows show compact session ownership symbols (`■`, `◆`, `□`, `◇`, `–`) with a hover tooltip in the common list. Supports search across active and archived tasks, hiding task statuses, inline editing, confirmed deletion, status actions, and collapsing state persisted per project.
- **Spec links with anchors**: tasks can link to a document section, not just a whole file. Clicking a Markdown spec link opens a readable rendered preview of the full document, scrolled to the anchored section, with an **Open source** action at the anchor line; other local files open in the source viewer, and URLs open in the browser with their fragment.
- **Reliable persistence**: serialized mutations, atomic writes, file watching for external edits, and quarantine of corrupt task files.

## Screenshots

Main panel with the current path, focused subtree, one-symbol ownership badges, spec links, statuses, row actions, other roots, and archive:

![TaskCone panel](docs/screenshots/taskcone-panel.png)

Status filter with **Done** hidden (`Filter · 1`), compact single-column **Hide statuses** panel, and `Show all` / `Close`:

![TaskCone status filter](docs/screenshots/taskcone-status-filter.png)

Search across active and archived roots with ancestor context:

![TaskCone search](docs/screenshots/taskcone-search.png)

Inline editing of title and spec link:

![TaskCone inline edit](docs/screenshots/taskcone-edit.png)

Markdown spec preview of the full document opened at the anchored section, with **Open source** at the anchor line:

![TaskCone spec preview](docs/screenshots/taskcone-spec-preview.png)

## Requirements

- OpenCode with plugin support for `@opencode/plugin` 2.6+.
- Rune / OpenCode Desktop 2.6+ (GUI contract `1.15`) for the panel.
- Node.js 24+ for running the tests.

The server half (`task_*` tools, commands, RPC) works without the desktop panel. The GUI panel requires Rune / OpenCode Desktop.

## Installation

### From GitHub

With OpenCode V2, install the plugin directly from the repository (the plugin package lives in the `taskcone/` subdirectory):

```sh
opencode plugin add 'github:xirurr/TaskCone#main::path:taskcone'
```

The `#main` ref follows new commits automatically. Pin a tag or commit hash instead if you want a fixed version.

OpenCode Desktop asks for approval the first time the plugin or its GUI part runs. Allow the `server-write` capability for the desktop panel.

To inspect or manage installed package plugins:

```sh
opencode plugin list
opencode plugin check
opencode plugin update
```

### From a local checkout

1. Clone this repository to a directory of your choice.
2. Add the `taskcone` plugin directory to the `plugins` array in `~/.config/opencode/opencode.json`:

```json
{
  "plugins": [
    "/absolute/path/to/TaskCone/taskcone"
  ]
}
```

On Windows, use forward slashes or escaped backslashes in the path.

3. OpenCode reloads config changes automatically; for the desktop GUI use **Settings → Extensions → Plugins → Reload** if needed. If Rune asks to confirm the plugin capability, allow `server-write`.

The task file is created automatically on first use at `<project>/.opencode/tasks.json`.

## Agent tools

All tools are registered by the `taskcone` plugin:

| Tool | Purpose |
|---|---|
| `task_new` | Create a new root task, make it current for this session, and bind it to this session. Optional `spec` (path or URL, optionally with `#anchor`). |
| `task_add` | Add a subtask under this session's current task or specified `parentId`; bind it to this session. Optional `spec`. |
| `task_edit` | Rename a task and/or change its `spec` in place. |
| `task_delete` | Delete a task and all its descendants permanently. |
| `task_spec` | Attach, change, or clear a task's `spec` link. |
| `task_start` | Mark a task and all its descendants in progress, make it current for this session, and bind them to this session. |
| `task_pending` | Return a task and all its descendants to pending (moves current pointers that referenced the subtree to the nearest open ancestor). |
| `task_done` | Mark a task and all its descendants done. Closing a root archives it and clears pointers to it. |
| `task_cancel` | Cancel a task and all its descendants; archives a fully closed root and clears pointers to the subtree. |
| `task_archive` | Hide an unfinished root in the archive and clear pointers to it. |
| `task_unarchive` | Restore an archived root and apply the root's status to all its descendants. |
| `task_list` | Show the project task tree with this session's current marker and ownership tags, including subagent tasks. |

Commands:

- `/task-new <title>` - create a root task bound to the current session and ask the agent to work on it.
- `/task-add <title>` - add a subtask under the current task and continue.

On every prompt the plugin updates `session.instructions.entry` under the key `taskcone` with the usage rules and a compact summary of open roots with ownership tags (including subagent ownership), this session's current path, and the archived-root count. No global `AGENTS.md` changes are required.

## Desktop panel

Open the **TaskCone** panel from the side panel, the composer pill, or the command **TaskCone: open panel**.

- The current task path for the panel's session is shown at the top.
- Each row has a compact one-symbol ownership badge in the common list, with a hover tooltip and screen-reader label: `■` for `this` (task of the open session), `◆` for `this(subagent)` (task of a subagent child of the open session), `□` for `other` (task of another session), `◇` for `other(subagent)` (task of a subagent of another session), and `–` for `shared` (no session owner). Filled means this session or its descendants, hollow means another session; square means session, diamond means subagent. Ownership is relative to the open session and resolved from the host session `parentId` chain: from a root session its subagent tasks are `◆`, while inside a subagent session the parent and sibling sessions' tasks are `□`/`◇`, not `■`/`◆`, so historical tasks never look like this agent session's work.
- The subtree of the session's current root is expanded; other roots are under **Other tasks** and closed roots under **Archive**.
- Collapsed/expanded nodes, section visibility, and hidden statuses are persisted in the plugin's global `ui-state` store per project directory.
- The composer pill above the chat shows the open task count and this session's current task title. Clicking it opens TaskCone, selects this session's current task (or the first open task when nothing is current), expands its ancestors and section, unhides statuses on its path if needed, and scrolls to it.
- The agent is instructed to refer to tasks in replies as Markdown links like `[Task title](taskcone://task/t2)` instead of bare ids or status markers. Clicking such a link opens TaskCone at that task, selects it, expands ancestors/sections, and scrolls to it.
- Each row supports `start`, pending, done, cancel, edit, delete, archive/unarchive, and opening the spec link. `start` and newly created tasks from the panel are bound to the panel's session; the panel sends its `sessionId` to the RPC.
- **Filter** sits beside the search field. Clicking it opens **Hide statuses** with checkboxes for `Pending`, `In progress`, `Done`, and `Cancelled`; the button shows `Filter · N` when N statuses are hidden. `Show all` clears the filter and `Close` collapses the panel without clearing it.
- Filtering hides matching rows only: visible children of a hidden task are lifted to the nearest visible ancestor, search results omit hidden tasks and hidden ancestor context, and switching the filter keeps the current path at the top. If the selected task is hidden, selection moves to its nearest visible ancestor or clears. When every task is hidden the panel shows `No visible tasks. Filter: N hidden.`
- `+ Sub` adds a child under the currently selected open task; selecting an archived or closed task blocks the action with a visible message.
- Clicking a row selects it. If you search, select a result, and clear the search, the task stays selected, its ancestors are expanded, the needed section opens, and the list scrolls to it.
- Search matches task title, id, and spec case-insensitively across active and archived roots, including ancestor context and archived matches, and works together with the status filter.
- Editing changes `title` and/or `spec` in place; deletion always asks for confirmation, with an extra warning when the task has subtasks.

### Spec links and anchors

A task's `spec` may be a path relative to the project root, an absolute path, a `file://` URL, or an `http(s)://` URL:

```text
docs/specs/api.md#authentication
docs/specs/api.md#L42
https://example.com/spec#section
```

Clicking a Markdown spec link (`.md`, `.markdown`, or `.mdx`) opens a readable rendered preview of the full document in a TaskCone dialog, scrolled to the section containing the spec anchor. The preview renders Markdown sections in a virtual list and uses a two-phase scroll (bottom, then anchored section) so the section starts at the top while earlier content remains scrollable above; headings and anchors inside fenced code blocks are not treated as section boundaries. The dialog header shows the spec path and anchor, and **Open source** closes the preview and opens the file in the side viewer at the resolved anchor line (or from the top when there is no anchor). If a Markdown file cannot be read, TaskCone falls back to opening it in the side viewer. Specs with other extensions open in the side viewer at the resolved line. Supported anchors:

- Markdown heading anchors, including GitHub-style slugs (lowercase, spaces become hyphens, punctuation dropped, duplicate headings get `-1`, `-2` suffixes).
- Explicit HTML anchors such as `<a id="task-t2"></a>`, `<a name="task-t2"></a>`, or any `id="..."` / `name="..."` attribute.
- Heading custom ids like `## Section {#task-t2}`.
- Line anchors `#L12` and line ranges `#L12-L20`.
- URL fragments are passed to the external browser unchanged.

The agent is instructed to give each task item its own anchor when one document serves several tasks: put `<a id="task-t2"></a>` on its own line before the section, or use a unique stable heading slug, set `spec` to `path#anchor`, and verify that the anchor exists. Line anchors are only a fallback because line numbers shift when documents change.

## Data and behavior

- Statuses: `pending`, `in_progress`, `done`, `cancelled`. The panel can hide any of them with the status filter.
- Each project gets `.opencode/tasks.json`; mutations are serialized through `TaskManager` and written atomically (temporary file + rename).
- Each task carries `sessionId` (or `null` for shared/legacy tasks). `task_new`, `task_add`, commands, and panel creation bind new tasks to the caller's session; `task_start` reassigns the task and its descendants to the calling session.
- Session ownership is relative to the caller's own session in the `parentID` chain, not only its root. From a root session, tasks owned by that root are `■`/`this session` and tasks owned by its descendant subagents are `◆`/`this(subagent)`/`subagent of this session`. From inside a subagent session, only its own tasks are `■`/`this session` and tasks of its nested child subagents are `◆`/`this(subagent)`; tasks of its parent root and sibling subagents are `□`/`other session` or `◇`/`other session (subagent)`, so old tasks from before the subagent session existed are not marked as current. A different root session in another window stays `other`/`□`/`◇` and is never merged. Current pointers remain keyed by the actual session id, so the parent and its subagents do not overwrite each other's current task.
- `currentBySession` maps each session id to its own current task. A legacy single `currentTaskId` is kept as a compatibility mirror, and files without `currentBySession` are migrated on load from `currentTaskId` plus the task's `sessionId`. Stale session pointers are dropped when their tasks are gone.
- Status changes still apply to the shared tree, but closing, deleting, or archiving a subtree moves every session pointer that referenced it to the nearest open ancestor or clears it. `task_pending` does the same for returned tasks.
- The repository validates the JSON structure. A corrupt file is renamed to `.corrupt-<timestamp>` instead of being overwritten silently.
- External file changes are picked up through `fs.watch` and trigger a `changed` RPC event, so the panel stays up to date across processes.
- Archived roots and their subtasks are read-only until unarchived. Unarchiving a root applies its status to all its descendants.
- The RPC namespace is `taskcone` with methods `list`, `newTask`, `addSubtask`, `edit`, `delete`, `start`, `pending`, `done`, `cancel`, `archive`, `unarchive` and event `changed`. RPC task creation and `start` accept an optional `sessionId` from the panel; agent tools use their tool context `sessionID` directly.

## Development

```bash
cd taskcone
npm install
npm test
```

The test suite runs with Node's built-in test runner: domain/application/adapter tests in `src/**/*.test.ts` and GUI model tests in `gui/*.test.cjs`.

Project layout:

```text
taskcone/
  index.ts                         OpenCode plugin entry
  src/domain/                      task model, tree helpers, status transitions
  src/application/                 TaskManager use cases, repository ports, session-family resolution
  src/infrastructure/              JSON task repository
  src/adapters/opencode/           tools, commands, summary, rendering
  src/adapters/rpc.ts              RPC contract
  gui/                             Rune / OpenCode Desktop Psychoscript panel
```

## Vibe coding disclaimer

This project was built with AI-assisted "vibe coding": the code was generated and iterated with LLM agents under human direction and review. It is provided **as-is**, without any warranty or guarantee of correctness, security, stability, or fitness for a particular purpose. Use it at your own risk: review the code, test it in your environment, and make sure it meets your requirements before using it in production. The warranty disclaimer in the [MIT License](LICENSE) applies to the entire project.

## License

MIT — see [LICENSE](LICENSE).
