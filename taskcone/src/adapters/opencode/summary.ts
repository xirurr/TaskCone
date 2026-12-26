import { currentTaskIdForSession, type TaskForest } from "../../domain/model.ts"
import { activeRoots, isOpen, pathTo, subtreeIds } from "../../domain/tree.ts"
import {
  fallbackScopeLookup,
  type SessionScopeLookup,
} from "../../application/sessionScope.ts"

const RULES = `Project task tree (TaskCone). Use the task_* tools; never rewrite the whole list.
Tracking in this tree is mandatory, not optional: update it as you work, without waiting for the user to ask.

Start and structure:
- New independent request, no active root, or current root complete: call task_new first (pass spec when a spec document exists).
- Next step, fix, or question inside the current task: use task_add under the current task or an explicit parent; pass its own spec when it points to a distinct document or section.
- User explicitly asks for a new task ("начни новую", "new task"): use task_new even if the current root is unfinished; never cancel or complete the old root.

Spec links and anchors:
- A spec is a relative local path or URL, optionally with #anchor to target a section: docs/spec.md#design or https://example.com/spec#section.
- Every task item should point to the exact part of the document it covers, not the whole file. When one document serves several task items, give each item its own anchor.
- To anchor a task item in a document, add an explicit anchor on its own line immediately before that item's section or paragraph: <a id="task-t2"></a>. Prefer stable ASCII kebab-case ids (task-t2, task-t2-build). A heading anchor (docs/spec.md#section-slug) also works when its GitHub-style slug is unique and stable (lowercase, spaces become hyphens, punctuation dropped); the plugin resolves both.
- Then set the task's spec to path#anchor (e.g. docs/spec.md#task-t2) and verify that the anchor exists in the document. Use #L42 line anchors only as a fallback because line numbers shift when the document changes.
- Root tasks may link to the whole document or overview anchor; subtasks get their own anchors instead of copying the root spec blindly.
- When a document edit changes an anchor or heading, update every affected task spec with task_edit or task_spec. Omit #anchor only when the task really concerns the entire document.

Task links in replies:
- When you mention a task in a message to the user, link to it with Markdown using the task id: [Task title](taskcone://task/t2). Clicking the link opens TaskCone at that task.
- Never refer to a task only by a bare id or status marker (for example "t2" or "working on t2"); use the task link instead.
- Use only ids from the current task tree; never invent task ids or links.

Change existing tasks (never recreate just to edit):
- Rename or change the spec of an existing task: use task_edit(id, title?, spec?); keep the same id, children, and status.
- Set or clear only the spec: use task_spec(id, spec) (empty string clears); a spec link (relative local path or URL, optionally with #anchor) can belong to any task or subtask. Give a subtask its own spec and anchor when it points to a distinct document or section instead of copying the root spec blindly.
- Remove an obsolete task or subtree: use task_delete(id); it also deletes all descendants.
- Never cancel a batch of tasks and create replacements to rename, relink, or reorganize them. Edit existing tasks in place and add only genuinely new ones.

Session ownership:
- The project task tree is shared by all sessions, but each session has its own current task pointer.
- task_new/task_add bind created tasks to this session; task_start claims the task and its descendants for this session and makes the task current for this session.
- Subagent child sessions belong to their parent root session: tasks created or worked on by a subagent of this session are this session's subagent tasks, not foreign tasks from another session.
- Tasks owned by a different root session stay other session tasks.
- Status changes still apply to the shared tree; closing, deleting or archiving a task moves or clears every session's pointer that referenced it.

Status flow:
- task_start(id) when starting an item; marks the task and all its descendants in_progress and makes it the current task for this session.
- task_pending(id) when a task was started by mistake or should be pending again; marks the task and all its descendants pending and moves current to the nearest open ancestor if it was in the subtree.
- task_done(id) immediately after the work is verified. Marks the task and all its descendants done; closing a root auto-archives it.
- task_cancel(id) to abandon a task and all its descendants; marks the task and all its descendants cancelled and archives a fully closed root.
- task_archive(rootId) hides an unfinished root without cancelling it; task_unarchive(rootId) brings it back and applies the root's status to all its descendants.
- Archived roots and their subtasks are read-only: call task_unarchive first, then edit, delete, or change status.
- Call task_list if unsure which ids exist before editing, deleting, or changing status.`

function ownerTag(
  sessionId: string | null | undefined,
  owner: string | null,
  scopeOf: SessionScopeLookup,
): string {
  if (!sessionId) return ""
  if (owner === null) return " [shared]"
  const callerScope = scopeOf(sessionId)
  const ownerScope = scopeOf(owner)
  const same = callerScope !== null && ownerScope !== null && callerScope.rootId === ownerScope.rootId
  const subagent = ownerScope !== null && ownerScope.isSubagent
  if (same) return subagent ? " [this session (subagent)]" : " [this session]"
  return subagent ? " [other session (subagent)]" : " [other session]"
}

export function buildSummary(
  forest: TaskForest,
  sessionId?: string | null,
  scopeOf: SessionScopeLookup = fallbackScopeLookup,
): string {
  const lines = [RULES, ""]
  const roots = activeRoots(forest)

  if (roots.length === 0) {
    lines.push("No active tasks. Create one with task_new.")
  } else {
    lines.push("Open roots:")
    for (const rootId of roots) {
      const root = forest.tasks[rootId]
      const open = subtreeIds(forest, rootId).filter((id) => isOpen(forest.tasks[id].status)).length
      const spec = root.spec
      const specSuffix = spec ? ` [spec: ${spec}]` : ""
      const owner = ownerTag(sessionId, root.sessionId, scopeOf)
      lines.push(`- ${rootId}: ${root.title} (${open} open)${owner}${specSuffix}`)
    }
  }

  const currentId = currentTaskIdForSession(forest, sessionId)
  if (currentId !== null) {
    const path = pathTo(forest, currentId)
      .map((id) => `${id}: ${forest.tasks[id].title}`)
      .join(" > ")
    const spec = forest.tasks[currentId]?.spec
    const suffix = spec ? ` [spec: ${spec}]` : ""
    lines.push(`Current: ${path}${suffix}`)
  } else if (sessionId) {
    lines.push("Current: none for this session")
  }

  if (forest.archivedRootIds.length > 0) {
    lines.push(`Archived roots: ${forest.archivedRootIds.length}`)
  }

  return lines.join("\n")
}
