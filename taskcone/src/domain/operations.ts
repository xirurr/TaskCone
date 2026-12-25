import {
  DomainError,
  currentTaskIdForSession,
  normalizeSpec,
  type Task,
  type TaskForest,
  type TaskId,
  type TaskStatus,
} from "./model.ts"
import { activeRoots, isComplete, isOpen, pathTo, subtreeIds } from "./tree.ts"

export interface TaskDraft {
  id: TaskId
  title: string
  now: number
  sessionId: string | null
  spec?: string | null
}

export interface TaskPatch {
  title?: string
  spec?: string | null | undefined
}

function requireTask(forest: TaskForest, id: TaskId): Task {
  const task = forest.tasks[id]
  if (!task) throw new DomainError("not_found")
  return task
}

function sessionMap(forest: TaskForest): Record<string, TaskId> {
  if (!forest.currentBySession) forest.currentBySession = {}
  return forest.currentBySession
}

function setSessionCurrent(forest: TaskForest, sessionId: string | null | undefined, id: TaskId): void {
  if (typeof sessionId !== "string" || sessionId.length === 0) return
  sessionMap(forest)[sessionId] = id
}

function moveSessionPointers(
  forest: TaskForest,
  affected: Set<TaskId>,
  replacement: TaskId | null,
): void {
  const map = sessionMap(forest)
  for (const [sessionId, currentId] of Object.entries(map)) {
    if (!affected.has(currentId)) continue
    if (replacement !== null) map[sessionId] = replacement
    else delete map[sessionId]
  }
}

function clearSessionPointersInRoot(forest: TaskForest, rootId: TaskId): void {
  const map = sessionMap(forest)
  for (const [sessionId, currentId] of Object.entries(map)) {
    if (rootOf(forest, currentId) === rootId) delete map[sessionId]
  }
}

function rootOf(forest: TaskForest, id: TaskId): TaskId | null {
  return pathTo(forest, id)[0] ?? null
}

function requireNotArchived(forest: TaskForest, id: TaskId): void {
  const root = rootOf(forest, id)
  if (root !== null && forest.archivedRootIds.includes(root)) {
    throw new DomainError("archived_root")
  }
}

function nearestOpenAncestor(forest: TaskForest, id: TaskId): TaskId | null {
  let parentId = forest.tasks[id]?.parentId ?? null
  while (parentId !== null) {
    const parent = forest.tasks[parentId]
    if (!parent) return null
    if (isOpen(parent.status)) return parentId
    parentId = parent.parentId
  }
  return null
}

function afterClose(forest: TaskForest, id: TaskId): void {
  const closed = new Set(subtreeIds(forest, id))
  const replacement = nearestOpenAncestor(forest, id)
  if (forest.currentTaskId !== null && closed.has(forest.currentTaskId)) {
    forest.currentTaskId = replacement
  }
  moveSessionPointers(forest, closed, replacement)

  const root = rootOf(forest, id)
  if (root === null || !isComplete(forest, root)) return

  if (!forest.archivedRootIds.includes(root)) {
    forest.archivedRootIds.push(root)
  }
  if (forest.currentTaskId !== null && rootOf(forest, forest.currentTaskId) === root) {
    forest.currentTaskId = null
  }
  clearSessionPointersInRoot(forest, root)
}

function applySubtreeStatus(
  forest: TaskForest,
  id: TaskId,
  status: TaskStatus,
  now: number,
): void {
  for (const taskId of subtreeIds(forest, id)) {
    const task = forest.tasks[taskId]
    if (!task) continue
    task.status = status
    task.updatedAt = now
  }
}

export function newRoot(forest: TaskForest, draft: TaskDraft): TaskForest {
  const next = structuredClone(forest)
  const task: Task = {
    id: draft.id,
    title: draft.title,
    status: "in_progress",
    parentId: null,
    childIds: [],
    order: next.rootIds.length,
    createdAt: draft.now,
    updatedAt: draft.now,
    sessionId: draft.sessionId,
    spec: normalizeSpec(draft.spec),
  }

  next.tasks[draft.id] = task
  next.rootIds.push(draft.id)
  next.currentTaskId = draft.id
  setSessionCurrent(next, draft.sessionId, draft.id)
  return next
}

export function addTask(
  forest: TaskForest,
  draft: TaskDraft & { parentId: TaskId },
): TaskForest {
  const parent = requireTask(forest, draft.parentId)
  requireNotArchived(forest, draft.parentId)
  if (!isOpen(parent.status)) throw new DomainError("parent_closed")

  const next = structuredClone(forest)
  const parentInNext = next.tasks[draft.parentId]
  const task: Task = {
    id: draft.id,
    title: draft.title,
    status: "pending",
    parentId: draft.parentId,
    childIds: [],
    order: parentInNext.childIds.length,
    createdAt: draft.now,
    updatedAt: draft.now,
    sessionId: draft.sessionId,
    spec: normalizeSpec(draft.spec),
  }

  next.tasks[draft.id] = task
  parentInNext.childIds.push(draft.id)
  return next
}

export function start(
  forest: TaskForest,
  id: TaskId,
  now: number,
  sessionId?: string | null,
): TaskForest {
  requireTask(forest, id)
  requireNotArchived(forest, id)

  const next = structuredClone(forest)
  applySubtreeStatus(next, id, "in_progress", now)
  if (typeof sessionId === "string" && sessionId.length > 0) {
    for (const taskId of subtreeIds(next, id)) {
      const task = next.tasks[taskId]
      if (task) task.sessionId = sessionId
    }
    setSessionCurrent(next, sessionId, id)
  }
  next.currentTaskId = id
  return next
}

export function done(forest: TaskForest, id: TaskId, now: number): TaskForest {
  requireTask(forest, id)
  requireNotArchived(forest, id)

  const next = structuredClone(forest)
  applySubtreeStatus(next, id, "done", now)
  afterClose(next, id)
  return next
}

export function pending(forest: TaskForest, id: TaskId, now: number): TaskForest {
  const task = requireTask(forest, id)
  requireNotArchived(forest, id)
  if (task.parentId !== null) {
    const parent = forest.tasks[task.parentId]
    if (!parent || !isOpen(parent.status)) throw new DomainError("parent_closed")
  }

  const next = structuredClone(forest)
  applySubtreeStatus(next, id, "pending", now)
  const closed = new Set(subtreeIds(next, id))
  const replacement = nearestOpenAncestor(next, id)
  if (next.currentTaskId !== null && closed.has(next.currentTaskId)) {
    next.currentTaskId = replacement
  }
  moveSessionPointers(next, closed, replacement)
  return next
}

export function editTask(
  forest: TaskForest,
  id: TaskId,
  patch: TaskPatch,
  now: number,
): TaskForest {
  requireTask(forest, id)
  requireNotArchived(forest, id)
  if (patch.title === undefined && patch.spec === undefined) {
    throw new Error("nothing_to_update")
  }

  const next = structuredClone(forest)
  if (patch.title !== undefined) {
    const title = patch.title.trim()
    if (!title) throw new Error("title_required")
    next.tasks[id].title = title
  }
  if (patch.spec !== undefined) {
    next.tasks[id].spec = normalizeSpec(patch.spec)
  }
  next.tasks[id].updatedAt = now
  return next
}

export function deleteTask(forest: TaskForest, id: TaskId): TaskForest {
  const task = requireTask(forest, id)
  requireNotArchived(forest, id)
  const doomed = new Set(subtreeIds(forest, id))
  const next = structuredClone(forest)

  for (const doomedId of doomed) delete next.tasks[doomedId]
  if (task.parentId !== null) {
    const parent = next.tasks[task.parentId]
    if (parent) {
      parent.childIds = parent.childIds.filter((childId) => childId !== id)
    }
  } else {
    next.rootIds = next.rootIds.filter((rootId) => rootId !== id)
  }
  next.archivedRootIds = next.archivedRootIds.filter((rootId) => !doomed.has(rootId))

  let replacement: TaskId | null = null
  let parentId: TaskId | null = task.parentId
  while (parentId !== null) {
    const parent = next.tasks[parentId]
    if (!parent) break
    if (isOpen(parent.status)) {
      replacement = parentId
      break
    }
    parentId = parent.parentId
  }
  if (next.currentTaskId !== null && doomed.has(next.currentTaskId)) {
    next.currentTaskId = replacement
  }
  moveSessionPointers(next, doomed, replacement)

  return next
}

export function setSpec(
  forest: TaskForest,
  id: TaskId,
  spec: string | null | undefined,
  now: number,
): TaskForest {
  requireTask(forest, id)
  requireNotArchived(forest, id)
  const next = structuredClone(forest)
  next.tasks[id].spec = normalizeSpec(spec)
  next.tasks[id].updatedAt = now
  return next
}

export function cancel(forest: TaskForest, id: TaskId, now: number): TaskForest {
  requireTask(forest, id)
  requireNotArchived(forest, id)

  const next = structuredClone(forest)
  applySubtreeStatus(next, id, "cancelled", now)
  afterClose(next, id)
  return next
}

export function archiveRoot(forest: TaskForest, rootId: TaskId, now: number): TaskForest {
  requireTask(forest, rootId)
  if (rootOf(forest, rootId) !== rootId) throw new DomainError("not_found")

  const next = structuredClone(forest)
  if (!next.archivedRootIds.includes(rootId)) {
    next.archivedRootIds.push(rootId)
  }
  if (next.currentTaskId !== null && rootOf(next, next.currentTaskId) === rootId) {
    next.currentTaskId = null
  }
  clearSessionPointersInRoot(next, rootId)
  return next
}

export function unarchiveRoot(forest: TaskForest, rootId: TaskId, now: number): TaskForest {
  requireTask(forest, rootId)
  if (rootOf(forest, rootId) !== rootId) throw new DomainError("not_found")

  const next = structuredClone(forest)
  next.archivedRootIds = next.archivedRootIds.filter((id) => id !== rootId)
  const rootStatus = next.tasks[rootId].status
  for (const taskId of subtreeIds(next, rootId)) {
    if (taskId === rootId) continue
    const task = next.tasks[taskId]
    if (!task || task.status === rootStatus) continue
    task.status = rootStatus
    task.updatedAt = now
  }
  return next
}

export function defaultParent(forest: TaskForest, sessionId?: string | null): TaskId | null {
  const currentId = currentTaskIdForSession(forest, sessionId)
  if (currentId !== null) {
    const current = forest.tasks[currentId]
    const root = current ? rootOf(forest, currentId) : null
    if (
      current !== undefined &&
      isOpen(current.status) &&
      root !== null &&
      activeRoots(forest).includes(root)
    ) {
      return currentId
    }
  }

  const roots = activeRoots(forest)
  return roots.length === 1 ? roots[0] : null
}
