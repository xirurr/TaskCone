import type { TaskForest, TaskId } from "../../domain/model.ts"

export function renderForest(forest: TaskForest): string {
  const lines: string[] = []

  const render = (id: TaskId, depth: number, archived: boolean) => {
    const task = forest.tasks[id]
    if (!task) return

    const indent = "  ".repeat(depth)
    const parts = [
      archived ? "archived" : "",
      forest.currentTaskId === id ? "current" : "",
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
