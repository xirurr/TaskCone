import { createEmptyForest, type TaskForest } from "../domain/model.ts"
import type { TaskRepository } from "./ports.ts"

export function createInMemoryRepository(initial?: TaskForest): TaskRepository {
  let forest = initial ? structuredClone(initial) : createEmptyForest()

  return {
    load: async () => structuredClone(forest),
    save: async (next) => {
      forest = structuredClone(next)
    },
    watch: () => () => {},
  }
}
