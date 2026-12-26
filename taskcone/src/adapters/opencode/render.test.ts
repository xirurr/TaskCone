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

test("renderForest tags subagent ownership in this and other session families", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["r1", "r2", "r3", "r4"]
  forest.tasks = {
    r1: task("r1", { sessionId: "s1" }),
    r2: task("r2", { sessionId: "sub1" }),
    r3: task("r3", { sessionId: "s2" }),
    r4: task("r4", { sessionId: "sub2" }),
  }
  const scopes = {
    s1: { rootId: "s1", isSubagent: false },
    sub1: { rootId: "s1", isSubagent: true },
    s2: { rootId: "s2", isSubagent: false },
    sub2: { rootId: "s2", isSubagent: true },
  }
  const scopeOf = (id: string | null | undefined) =>
    id ? (scopes[id] ?? { rootId: id, isSubagent: false }) : null

  const lines = renderForest(forest, "s1", scopeOf).split("\n")
  assert.equal(lines[0], "[pending] r1 Task r1 (this session)")
  assert.equal(lines[1], "[pending] r2 Task r2 (subagent of this session)")
  assert.equal(lines[2], "[pending] r3 Task r3 (other session)")
  assert.equal(lines[3], "[pending] r4 Task r4 (subagent of another session)")
})

test("renderForest treats parent and sibling tasks as other from a subagent session", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["r1", "r2", "r3", "r4", "r5"]
  forest.tasks = {
    r1: task("r1", { sessionId: "root" }),
    r2: task("r2", { sessionId: "sub" }),
    r3: task("r3", { sessionId: "grand" }),
    r4: task("r4", { sessionId: "sibling" }),
    r5: task("r5", { sessionId: "other" }),
  }
  const scopes = {
    root: { rootId: "root", isSubagent: false, ancestors: [] },
    sub: { rootId: "root", isSubagent: true, ancestors: ["root"] },
    grand: { rootId: "root", isSubagent: true, ancestors: ["sub", "root"] },
    sibling: { rootId: "root", isSubagent: true, ancestors: ["root"] },
    other: { rootId: "other", isSubagent: false, ancestors: [] },
  }
  const scopeOf = (id: string | null | undefined) =>
    id ? (scopes[id] ?? { rootId: id, isSubagent: false, ancestors: [] }) : null

  const lines = renderForest(forest, "sub", scopeOf).split("\n")
  assert.equal(lines[0], "[pending] r1 Task r1 (other session)")
  assert.equal(lines[1], "[pending] r2 Task r2 (this session)")
  assert.equal(lines[2], "[pending] r3 Task r3 (subagent of this session)")
  assert.equal(lines[3], "[pending] r4 Task r4 (subagent of another session)")
  assert.equal(lines[4], "[pending] r5 Task r5 (other session)")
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
