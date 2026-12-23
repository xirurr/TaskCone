import type { TaskForest, TaskId, TaskStatus } from "./model.ts"

export function isOpen(status: TaskStatus): boolean {
  return status === "pending" || status === "in_progress"
}

export function subtreeIds(forest: TaskForest, id: TaskId): TaskId[] {
  const result: TaskId[] = []
  const queue: TaskId[] = [id]
  const seen = new Set<TaskId>()

  while (queue.length > 0) {
    const current = queue.shift() as TaskId
    if (seen.has(current)) continue
    seen.add(current)

    const task = forest.tasks[current]
    if (!task) continue

    result.push(current)
    queue.push(...task.childIds)
  }

  return result
}

export function isComplete(forest: TaskForest, rootId: TaskId): boolean {
  const ids = subtreeIds(forest, rootId)
  if (ids.length === 0) return false

  return ids.every((id) => {
    const status = forest.tasks[id]?.status
    return status === "done" || status === "cancelled"
  })
}

export function activeRoots(forest: TaskForest): TaskId[] {
  return forest.rootIds.filter((rootId) => {
    if (forest.archivedRootIds.includes(rootId)) return false
    return subtreeIds(forest, rootId).some((id) => {
      const task = forest.tasks[id]
      return task !== undefined && isOpen(task.status)
    })
  })
}

export function pathTo(forest: TaskForest, id: TaskId): TaskId[] {
  const path: TaskId[] = []
  const seen = new Set<TaskId>()
  let current: TaskId | null = id

  while (current !== null && !seen.has(current)) {
    const task = forest.tasks[current]
    if (!task) break

    path.unshift(current)
    seen.add(current)
    current = task.parentId
  }

  return path
}
