import type { DomainError, TaskForest } from "../../domain/model.ts"

export interface DomainErrorPayload {
  id?: string
}

function taskLabel(forest: TaskForest | null, id: string): string {
  const title = forest?.tasks[id]?.title
  return title ? `${id} "${title}"` : id
}

export function describeDomainError(
  error: DomainError,
  forest: TaskForest | null,
  id: string | undefined,
  forAgent = false,
): { message: string; data: DomainErrorPayload } {
  const data: DomainErrorPayload = {}
  if (id) data.id = id

  switch (error.code) {
    case "archived_root": {
      const target = id ? taskLabel(forest, id) : "this task"
      const base = `${target} is in an archived root and is read-only. Unarchive the root first.`
      return {
        message: forAgent && id ? `${base} Call task_unarchive with the root id first.` : base,
        data,
      }
    }
    case "parent_closed": {
      const base = "The parent task is closed. Reopen it with task_start first or choose an open parent."
      return { message: base, data }
    }
    case "parent_required": {
      const base = "No active parent task is available. Start or create a task first."
      return {
        message: forAgent
          ? `${base} Pass parentId to task_add or create a root with task_new.`
          : base,
        data,
      }
    }
    case "not_found": {
      const target = id ? taskLabel(forest, id) : "the requested task"
      return { message: `${target} was not found.`, data }
    }
  }
}
