# TaskCone

Project-scoped hierarchical task tracking for [OpenCode](https://opencode.ai), with agent tools and a desktop panel for Rune / OpenCode Desktop.

Instead of a session-local todo list that a single model call can rewrite, TaskCone keeps one task tree per project in `.opencode/tasks.json`. All sessions and tabs of the project see the same tree, and the agent works with explicit `task_*` tools instead of replacing the whole list. The tree is shared, while active work is bound to sessions: each session has its own current task pointer and tasks carry the session that created or claimed them. Subagent child sessions belong to their parent session family, so subagent plans stay distinguishable without looking like foreign project tasks.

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
| `task_new` | Create a root task, make it current for this session, and bind it to this session. Optional `spec` with `#anchor`. |
| `task_add` | Add a subtask under this session's current task or the chosen parent, bound to this session. Optional `spec`. |
| `task_edit` | Rename a task and/or change its `spec` in place. |
| `task_delete` | Delete a task and all its descendants permanently. |
| `task_spec` | Attach, change, or clear a task's `spec` link. |
| `task_start` | Mark a task and all its descendants in progress, make it current for this session, and bind them to this session. |
| `task_pending` | Return a task and all its descendants to pending and move affected current pointers to the nearest open ancestor. |
| `task_done` | Complete a task and all its descendants; closing a root archives it and clears pointers to it. |
| `task_cancel` | Cancel a task and all its descendants and clear affected pointers. |
| `task_archive` / `task_unarchive` | Hide a root in the archive and clear pointers to it, or restore it and apply its status to all descendants. |
| `task_list` | Show the project task tree with this session's current marker and ownership tags, including subagent tasks. |

Commands: `/task-new <title>` and `/task-add <title>` create tasks bound to the current session. On every prompt the plugin injects usage rules and a compact summary of open roots with ownership tags (including subagent ownership), this session's current path, and the archived-root count.

## Desktop panel

- Current task path for the panel's session, focused root subtree, **Other tasks**, and **Archive**.
- One-symbol session ownership badges on rows in the common list with hover tooltips, relative to the open session: `■` `this` (task of this session), `◆` `this(subagent)` (task of a subagent child of this session), `□` `other` (task of another session), `◇` `other(subagent)` (task of a subagent of another session), and `–` `shared` (no session owner). Inside a subagent session, parent and sibling tasks are `other`/`other(subagent)`, never `this`.
- Statuses: `pending`, `in_progress`, `done`, `cancelled`.
- **Filter** beside search opens **Hide statuses** (`Pending`, `In progress`, `Done`, `Cancelled`) with `Show all` / `Close`; hidden statuses are persisted per project.
- Search matches title, id, and spec across active and archived roots with ancestor context.
- Inline editing of title and spec, confirmed deletion, status actions, archive/unarchive, and spec links with `#anchor` support. Markdown specs open in a readable rendered preview of the full document, scrolled to the anchored section, with an **Open source** action at the anchor line.
- `+ Sub` adds a child under the selected open task; archived/closed tasks are blocked.
- Clicking the composer pill opens TaskCone at this session's current task (or the first open task), selecting, revealing, and scrolling to it.
- Task references in agent replies are Markdown links like `[Task title](taskcone://task/t2)`; clicking one opens TaskCone at that task.
- Collapsed/expanded nodes, section visibility, and hidden statuses live in the global `ui-state` store per project directory.

## Data and behavior

- One `.opencode/tasks.json` per project, written atomically through `TaskManager`.
- Tasks store `sessionId` (`null` for shared/legacy tasks); creation binds to the caller's session and `task_start` claims the task and its descendants for the calling session.
- Ownership resolves the host session `parentID` chain relative to the caller's session: the panel shows filled/hollow squares for sessions and diamonds for subagents (`■`, `◆`, `□`, `◇`, `–`), while agent summaries and `task_list` use `[this session]`, `[this session (subagent)]`, `[other session]`, `[other session (subagent)]`, and `[shared]`. From a subagent session, tasks of its parent and sibling sessions are `other`/`other(subagent)`, not current. Different root sessions in another window are not merged.
- `currentBySession` stores each session's current task keyed by the actual session id, so the parent and its subagents do not overwrite each other's current task; legacy `currentTaskId` files are migrated on load. Closing, deleting, archiving, or returning a subtree to pending updates or clears every affected session pointer.
- Corrupt files are renamed to `.corrupt-<timestamp>` instead of being overwritten.
- External file changes are watched and broadcast through the `changed` RPC event.
- Archived roots and their subtasks are read-only until unarchived; unarchiving applies the root's status to all descendants.
- RPC namespace: `taskcone` (`list`, `newTask`, `addSubtask`, `edit`, `delete`, `start`, `pending`, `done`, `cancel`, `archive`, `unarchive`, event `changed`). RPC task creation and `start` accept an optional `sessionId` from the panel; agent tools use their tool context `sessionID` directly.

Full documentation, screenshots, and the source live at [github.com/xirurr/TaskCone](https://github.com/xirurr/TaskCone).

## License

MIT
