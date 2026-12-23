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
  currentTaskId: TaskId | null
  archivedRootIds: TaskId[]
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
    archivedRootIds: [],
  }
}
