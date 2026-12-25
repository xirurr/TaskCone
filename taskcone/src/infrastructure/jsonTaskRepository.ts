import { watch as fsWatch, promises as fs } from "node:fs"
import { basename, dirname } from "node:path"
import { createEmptyForest, normalizeSpec, type Task, type TaskForest } from "../domain/model.ts"
import type { TaskRepository } from "../application/ports.ts"

const STATUSES = new Set(["pending", "in_progress", "done", "cancelled"])

function isTask(value: unknown): value is Task {
  if (typeof value !== "object" || value === null) return false
  const task = value as Record<string, unknown>
  return (
    typeof task.id === "string" &&
    typeof task.title === "string" &&
    typeof task.status === "string" &&
    STATUSES.has(task.status) &&
    (task.parentId === null || typeof task.parentId === "string") &&
    Array.isArray(task.childIds) &&
    task.childIds.every((id) => typeof id === "string") &&
    typeof task.order === "number" &&
    typeof task.createdAt === "number" &&
    typeof task.updatedAt === "number" &&
    (task.sessionId === null || typeof task.sessionId === "string") &&
    (task.spec === undefined || task.spec === null || typeof task.spec === "string")
  )
}

function isCurrentBySession(value: unknown): value is Record<string, string> {
  if (value === undefined) return true
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  return Object.values(value).every((id) => typeof id === "string")
}

function isForest(value: unknown): value is TaskForest {
  if (typeof value !== "object" || value === null) return false
  const forest = value as Record<string, unknown>
  return (
    forest.version === 1 &&
    typeof forest.nextId === "number" &&
    Array.isArray(forest.rootIds) &&
    forest.rootIds.every((id) => typeof id === "string") &&
    Array.isArray(forest.archivedRootIds) &&
    forest.archivedRootIds.every((id) => typeof id === "string") &&
    typeof forest.tasks === "object" &&
    forest.tasks !== null &&
    Object.values(forest.tasks).every(isTask) &&
    (forest.currentTaskId === null || typeof forest.currentTaskId === "string") &&
    isCurrentBySession(forest.currentBySession)
  )
}

function normalizeCurrentBySession(parsed: TaskForest): void {
  const raw = parsed.currentBySession && typeof parsed.currentBySession === "object"
    ? parsed.currentBySession
    : {}
  const normalized: Record<string, string> = {}
  for (const [sessionId, id] of Object.entries(raw)) {
    if (typeof id === "string" && parsed.tasks[id]) normalized[sessionId] = id
  }
  if (Object.keys(normalized).length === 0 && parsed.currentTaskId !== null) {
    const current = parsed.tasks[parsed.currentTaskId]
    if (current && current.sessionId) normalized[current.sessionId] = current.id
  }
  parsed.currentBySession = normalized
}

export function createJsonTaskRepository(filePath: string): TaskRepository {
  return {
    async load() {
      let raw: string
      try {
        raw = await fs.readFile(filePath, "utf8")
      } catch (error) {
        if ((error as { code?: string }).code === "ENOENT") return createEmptyForest()
        throw error
      }

      try {
        const parsed = JSON.parse(raw) as unknown
        if (!isForest(parsed)) throw new Error("invalid forest")
        for (const task of Object.values(parsed.tasks)) {
          task.spec = normalizeSpec(task.spec)
        }
        normalizeCurrentBySession(parsed)
        return parsed
      } catch {
        await fs.rename(filePath, `${filePath}.corrupt-${Date.now()}`)
        return createEmptyForest()
      }
    },

    async save(forest) {
      await fs.mkdir(dirname(filePath), { recursive: true })
      const temporary = `${filePath}.${process.pid}.tmp`
      await fs.writeFile(temporary, JSON.stringify(forest, null, 2), "utf8")
      await fs.rename(temporary, filePath)
    },

    watch(onChange) {
      let timer: ReturnType<typeof setTimeout> | undefined

      try {
        const watcher = fsWatch(dirname(filePath), { persistent: false }, (_event, fileName) => {
          if (fileName && fileName !== basename(filePath)) return
          if (timer) clearTimeout(timer)
          timer = setTimeout(onChange, 200)
        })

        return () => {
          if (timer) clearTimeout(timer)
          watcher.close()
        }
      } catch {
        return () => {}
      }
    },
  }
}
