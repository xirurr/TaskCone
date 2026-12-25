import { test } from "node:test"
import assert from "node:assert/strict"
import { createEmptyForest, type Task } from "../../domain/model.ts"
import { renderForest } from "./render.ts"

function task(id: string, options: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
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

test("renderForest marks current and ownership per session", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["r1", "r2"]
  forest.tasks = {
    r1: task("r1", { title: "Root", status: "in_progress", sessionId: "s1", childIds: ["c1"] }),
    c1: task("c1", { title: "Child", parentId: "r1", sessionId: "s2" }),
    r2: task("r2", { title: "Shared", status: "pending" }),
  }
  forest.currentBySession = { s1: "r1", s2: "c1" }

  const lines = renderForest(forest, "s1").split("\n")
  assert.equal(lines[0], "[in_progress] r1 Root (current, this session)")
  assert.equal(lines[1], "  [pending] c1 Child (other session)")
  assert.equal(lines[2], "[pending] r2 Shared (shared)")

  const other = renderForest(forest, "s2").split("\n")
  assert.equal(other[0], "[in_progress] r1 Root (other session)")
  assert.equal(other[1], "  [pending] c1 Child (current, this session)")
})

test("renderForest includes the spec in the task suffix", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["root"]
  forest.currentTaskId = "root"
  forest.tasks = {
    root: task("root", { title: "Root", status: "in_progress", spec: "docs/spec.md", childIds: ["child"] }),
    child: task("child", { title: "Child", parentId: "root" }),
  }
  const lines = renderForest(forest).split("\n")
  assert.equal(lines[0], "[in_progress] root Root (current, spec: docs/spec.md)")
  assert.equal(lines[1], "  [pending] child Child")
})
