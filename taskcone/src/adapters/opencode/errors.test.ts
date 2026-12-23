import { test } from "node:test"
import assert from "node:assert/strict"
import { createEmptyForest, DomainError, type Task } from "../../domain/model.ts"
import { describeDomainError } from "./errors.ts"

function task(id: string, title: string, options: Partial<Task> = {}): Task {
  return {
    id,
    title,
    status: "pending",
    parentId: null,
    childIds: [],
    order: 0,
    createdAt: 0,
    updatedAt: 0,
    sessionId: null,
    spec: null,
    ...options,
  }
}

function forest() {
  const value = createEmptyForest()
  value.rootIds = ["t1"]
  value.tasks = {
    t1: task("t1", "Release", { status: "in_progress", childIds: ["t2"] }),
    t2: task("t2", "Build", { parentId: "t1", status: "in_progress" }),
  }
  return value
}

test("domain errors have actionable messages", () => {
  const data = forest()
  assert.match(
    describeDomainError(new DomainError("archived_root"), data, "t1", true).message,
    /task_unarchive/,
  )
  assert.match(
    describeDomainError(new DomainError("parent_closed"), data, "t1").message,
    /parent task is closed/i,
  )
  assert.match(
    describeDomainError(new DomainError("parent_required"), data, undefined, true).message,
    /parentId/,
  )
  assert.match(
    describeDomainError(new DomainError("not_found"), data, "t9").message,
    /t9 was not found/,
  )
})
