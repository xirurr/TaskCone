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
