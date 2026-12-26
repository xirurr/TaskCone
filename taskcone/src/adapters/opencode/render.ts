import { currentTaskIdForSession, type TaskForest, type TaskId } from "../../domain/model.ts"
import {
  fallbackScopeLookup,
  type SessionScopeLookup,
} from "../../application/sessionScope.ts"

function ownerPart(
  sessionId: string | null | undefined,
  owner: string | null,
  scopeOf: SessionScopeLookup,
): string {
  if (!sessionId) return ""
  if (owner === null) return "shared"
  const callerScope = scopeOf(sessionId)
  const ownerScope = scopeOf(owner)
  const same = callerScope !== null && ownerScope !== null && callerScope.rootId === ownerScope.rootId
  const subagent = ownerScope !== null && ownerScope.isSubagent
  if (same) return subagent ? "subagent of this session" : "this session"
  return subagent ? "subagent of another session" : "other session"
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
