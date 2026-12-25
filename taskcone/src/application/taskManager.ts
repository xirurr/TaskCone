import { DomainError, type Task, type TaskForest, type TaskId } from "../domain/model.ts"
import {
  addTask,
  archiveRoot,
  cancel,
  defaultParent,
  deleteTask,
  done,
  editTask,
  newRoot,
  pending,
  setSpec,
  start,
  unarchiveRoot,
  type TaskPatch,
} from "../domain/operations.ts"
import type { ChangeSink, Clock, TaskRepository } from "./ports.ts"

export interface TaskInput {
  title: string
  sessionId?: string | null
  spec?: string | null
}

export interface TaskEdit {
  title?: string
  spec?: string | null
}

export class TaskManager {
  private repository: TaskRepository
  private clock: Clock
  private sink: ChangeSink
  private queue: Promise<void> = Promise.resolve()

  constructor(repository: TaskRepository, clock: Clock, sink: ChangeSink) {
    this.repository = repository
    this.clock = clock
    this.sink = sink
  }

  async newTask(input: TaskInput): Promise<Task> {
    const title = requireTitle(input.title)
    return this.create((forest) =>
      newRoot(forest, {
        id: `t${forest.nextId}`,
        title,
        now: this.clock.now(),
        sessionId: input.sessionId ?? null,
        spec: input.spec,
      }),
    )
  }

  async addSubtask(input: TaskInput & { parentId?: TaskId }): Promise<Task> {
    const title = requireTitle(input.title)
    return this.create((forest) => {
      const parentId = input.parentId ?? defaultParent(forest, input.sessionId ?? null)
      if (parentId === null) throw new DomainError("parent_required")

      return addTask(forest, {
        id: `t${forest.nextId}`,
        title,
        parentId,
        now: this.clock.now(),
        sessionId: input.sessionId ?? null,
        spec: input.spec,
      })
    })
  }

  async start(id: TaskId, sessionId?: string | null): Promise<void> {
    await this.mutate((forest) => start(forest, id, this.clock.now(), sessionId ?? null))
  }

  async done(id: TaskId): Promise<void> {
    await this.mutate((forest) => done(forest, id, this.clock.now()))
  }

  async pending(id: TaskId): Promise<void> {
    await this.mutate((forest) => pending(forest, id, this.clock.now()))
  }

  async edit(id: TaskId, input: TaskEdit): Promise<void> {
    const patch: TaskPatch = {}
    if (input.title !== undefined) patch.title = requireTitle(input.title)
    if (input.spec !== undefined) patch.spec = input.spec
    if (patch.title === undefined && patch.spec === undefined) {
      throw new Error("nothing_to_update")
    }
    await this.mutate((forest) => editTask(forest, id, patch, this.clock.now()))
  }

  async delete(id: TaskId): Promise<void> {
    await this.mutate((forest) => deleteTask(forest, id))
  }

  async setSpec(id: TaskId, spec: string | null | undefined): Promise<void> {
    await this.mutate((forest) => setSpec(forest, id, spec, this.clock.now()))
  }

  async cancel(id: TaskId): Promise<void> {
    await this.mutate((forest) => cancel(forest, id, this.clock.now()))
  }

  async archive(id: TaskId): Promise<void> {
    await this.mutate((forest) => archiveRoot(forest, id, this.clock.now()))
  }

  async unarchive(id: TaskId): Promise<void> {
    await this.mutate((forest) => unarchiveRoot(forest, id, this.clock.now()))
  }

  async list(): Promise<TaskForest> {
    return this.repository.load()
  }

  private async create(build: (forest: TaskForest) => TaskForest): Promise<Task> {
    let created: Task | undefined

    await this.mutate((forest) => {
      const next = build(forest)
      created = next.tasks[`t${forest.nextId}`]
      next.nextId = forest.nextId + 1
      return next
    })

    if (!created) throw new Error("task_not_created")
    return created
  }

  private mutate(build: (forest: TaskForest) => TaskForest): Promise<void> {
    return this.enqueue(async () => {
      const forest = await this.repository.load()
      const next = build(forest)
      await this.repository.save(next)
      this.sink.changed()
    })
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work, work)
    this.queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
}

function requireTitle(title: string): string {
  const trimmed = title.trim()
  if (!trimmed) throw new Error("title_required")
  return trimmed
}
