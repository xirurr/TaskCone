import type { TaskForest } from "../domain/model.ts"

export interface TaskRepository {
  load(): Promise<TaskForest>
  save(forest: TaskForest): Promise<void>
  watch(onChange: () => void): () => void
}

export interface Clock {
  now(): number
}

export interface ChangeSink {
  changed(): void
}
