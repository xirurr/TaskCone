import { currentTaskIdForSession, type TaskForest, type TaskId } from "../../domain/model.ts"

function ownerPart(sessionId: string | null | undefined, owner: string | null): string {
  if (!sessionId) return ""
  if (owner === null) return "shared"
  return owner === sessionId ? "this session" : "other session"
}

export function renderForest(forest: TaskForest, sessionId?: string | null): string {
  const lines: string[] = []
  const currentId = currentTaskIdForSession(forest, sessionId)

  const render = (id: TaskId, depth: number, archived: boolean) => {
    const task = forest.tasks[id]
    if (!task) return

    const indent = "  ".repeat(depth)
    const parts = [
      archived ? "archived" : "",
      currentId === id ? "current" : "",
      ownerPart(sessionId, task.sessionId),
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
