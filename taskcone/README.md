# TaskCone

Project-scoped hierarchical task tracking for [OpenCode](https://opencode.ai), with agent tools and a desktop panel for Rune / OpenCode Desktop.

Instead of a session-local todo list that a single model call can rewrite, TaskCone keeps one task tree per project in `.opencode/tasks.json`. All sessions and tabs of the project see the same tree, and the agent works with explicit `task_*` tools instead of replacing the whole list.

## Installation

To install from GitHub (the plugin package lives in the `taskcone/` subdirectory):

```sh
opencode plugin add 'github:xirurr/TaskCone#main::path:taskcone'
```

The `#main` ref follows new commits automatically. Pin a tag or commit hash instead if you want a fixed version.

OpenCode Desktop asks for approval the first time the plugin or its GUI part runs. Allow the `server-write` capability for the desktop panel.

Requirements: OpenCode V2 with plugin support for `@opencode/plugin` 2.6+, and Rune / OpenCode Desktop 2.6+ for the panel. The server half (`task_*` tools, commands, RPC) works without the desktop panel.

## Screenshots

![TaskCone panel](https://raw.githubusercontent.com/xirurr/TaskCone/main/docs/screenshots/taskcone-panel.png)

![TaskCone status filter](https://raw.githubusercontent.com/xirurr/TaskCone/main/docs/screenshots/taskcone-status-filter.png)

More screenshots: [search](https://raw.githubusercontent.com/xirurr/TaskCone/main/docs/screenshots/taskcone-search.png), [inline edit](https://raw.githubusercontent.com/xirurr/TaskCone/main/docs/screenshots/taskcone-edit.png), [spec preview](https://raw.githubusercontent.com/xirurr/TaskCone/main/docs/screenshots/taskcone-spec-preview.png).

## Agent tools

| Tool | Purpose |
|---|---|
| `task_new` | Create a root task and make it current. Optional `spec` with `#anchor`. |
| `task_add` | Add a subtask under the current or chosen parent. Optional `spec`. |
| `task_edit` | Rename a task and/or change its `spec` in place. |
| `task_delete` | Delete a task and all its descendants permanently. |
| `task_spec` | Attach, change, or clear a task's `spec` link. |
| `task_start` | Mark a task and all its descendants in progress and make it current. |
| `task_pending` | Return a task and all its descendants to pending. |
| `task_done` | Complete a task and all its descendants; closing a root archives it. |
| `task_cancel` | Cancel a task and all its descendants. |
| `task_archive` / `task_unarchive` | Hide a root in the archive, or restore it and apply its status to all descendants. |
| `task_list` | Show the project task tree. |

Commands: `/task-new <title>` and `/task-add <title>`. On every prompt the plugin injects usage rules and a compact summary of open roots, the current path, and the archived-root count.

## Desktop panel

- Current task path, focused root subtree, **Other tasks**, and **Archive**.
- Statuses: `pending`, `in_progress`, `done`, `cancelled`.
- **Filter** beside search opens **Hide statuses** (`Pending`, `In progress`, `Done`, `Cancelled`) with `Show all` / `Close`; hidden statuses are persisted per project.
- Search matches title, id, and spec across active and archived roots with ancestor context.
- Inline editing of title and spec, confirmed deletion, status actions, archive/unarchive, and spec links with `#anchor` support. Markdown specs open in a readable rendered preview at the anchored section, with a **Show full document** toggle and an **Open source** action at the anchor line.
- `+ Sub` adds a child under the selected open task; archived/closed tasks are blocked.
- Clicking the composer pill opens TaskCone at the current task (or the first open task), selecting, revealing, and scrolling to it.
- Task references in agent replies are Markdown links like `[Task title](taskcone://task/t2)`; clicking one opens TaskCone at that task.
- Collapsed/expanded nodes, section visibility, and hidden statuses live in the global `ui-state` store per project directory.

## Data and behavior

- One `.opencode/tasks.json` per project, written atomically through `TaskManager`.
- Corrupt files are renamed to `.corrupt-<timestamp>` instead of being overwritten.
- External file changes are watched and broadcast through the `changed` RPC event.
- Archived roots and their subtasks are read-only until unarchived; unarchiving applies the root's status to all descendants.
- RPC namespace: `taskcone` (`list`, `newTask`, `addSubtask`, `edit`, `delete`, `start`, `pending`, `done`, `cancel`, `archive`, `unarchive`, event `changed`).

Full documentation, screenshots, and the source live at [github.com/xirurr/TaskCone](https://github.com/xirurr/TaskCone).

## License

MIT
