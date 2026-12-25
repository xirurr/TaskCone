export type TaskId = string

export type TaskStatus = "pending" | "in_progress" | "done" | "cancelled"

export interface Task {
  id: TaskId
  title: string
  status: TaskStatus
  parentId: TaskId | null
  childIds: TaskId[]
  order: number
  createdAt: number
  updatedAt: number
  sessionId: string | null
  spec: string | null
}

export interface TaskForest {
  version: 1
  nextId: number
  rootIds: TaskId[]
  tasks: Record<TaskId, Task>
  /** Legacy mirror kept for older readers and unstaged callers. */
  currentTaskId: TaskId | null
  /** Current task pointer per OpenCode session. */
  currentBySession: Record<string, TaskId>
  archivedRootIds: TaskId[]
}

function validTaskId(forest: TaskForest, id: string | null | undefined): TaskId | null {
  return typeof id === "string" && forest.tasks[id] ? id : null
}

export function currentTaskIdForSession(
  forest: TaskForest,
  sessionId?: string | null,
): TaskId | null {
  if (typeof sessionId === "string" && sessionId.length > 0) {
    if (!forest.currentBySession) return validTaskId(forest, forest.currentTaskId)
    return validTaskId(forest, forest.currentBySession[sessionId])
  }
  return validTaskId(forest, forest.currentTaskId)
}

export type DomainErrorCode =
  | "not_found"
  | "archived_root"
  | "parent_closed"
  | "parent_required"

export interface DomainErrorDetails {}

export class DomainError extends Error {
  code: DomainErrorCode
  details: DomainErrorDetails

  constructor(code: DomainErrorCode, details: DomainErrorDetails = {}) {
    super(code)
    this.name = "DomainError"
    this.code = code
    this.details = details
  }
}

export function normalizeSpec(spec: string | null | undefined): string | null {
  if (spec === null || spec === undefined) return null
  const trimmed = spec.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function createEmptyForest(): TaskForest {
  return {
    version: 1,
    nextId: 1,
    rootIds: [],
    tasks: {},
    currentTaskId: null,
    currentBySession: {},
    archivedRootIds: [],
  }
}
