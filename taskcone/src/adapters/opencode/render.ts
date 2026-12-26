import { currentTaskIdForSession, type TaskForest, type TaskId } from "../../domain/model.ts"
import {
  fallbackScopeLookup,
  ownershipKind,
  type SessionScopeLookup,
} from "../../application/sessionScope.ts"

function ownerPart(
  sessionId: string | null | undefined,
  owner: string | null,
  scopeOf: SessionScopeLookup,
): string {
  const kind = ownershipKind(sessionId, owner, scopeOf)
  if (kind === null) return ""
  if (kind === "shared") return "shared"
  if (kind === "this") return "this session"
  if (kind === "this-subagent") return "subagent of this session"
  if (kind === "other-subagent") return "subagent of another session"
  return "other session"
}

export function renderForest(
  forest: TaskForest,
  sessionId?: string | null,
  scopeOf: SessionScopeLookup = fallbackScopeLookup,
): string {
  const lines: string[] = []
  const currentId = currentTaskIdForSession(forest, sessionId)

  const render = (id: TaskId, depth: number, archived: boolean) => {
    const task = forest.tasks[id]
    if (!task) return

    const indent = "  ".repeat(depth)
    const parts = [
      archived ? "archived" : "",
      currentId === id ? "current" : "",
      ownerPart(sessionId, task.sessionId, scopeOf),
      task.spec ? `spec: ${task.spec}` : "",
    ].filter(Boolean)
    const suffix = parts.length > 0 ? ` (${parts.join(", ")})` : ""
    lines.push(`${indent}[${task.status}] ${id} ${task.title}${suffix}`)

    for (const childId of task.childIds) render(childId, depth + 1, archived)
  }

  for (const rootId of forest.rootIds) {
    render(rootId, 0, forest.archivedRootIds.includes(rootId))
  }

  return lines.length > 0 ? lines.join("\n") : "No tasks."
}
