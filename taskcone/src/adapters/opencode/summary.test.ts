import { test } from "node:test"
import assert from "node:assert/strict"
import { createEmptyForest, type Task } from "../../domain/model.ts"
import { buildSummary } from "./summary.ts"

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

test("summary contains the classification rules", () => {
  const summary = buildSummary(createEmptyForest())
  assert.match(summary, /task_new/)
  assert.match(summary, /task_add/)
  assert.match(summary, /task_start/)
  assert.match(summary, /task_done/)
  assert.match(summary, /task_pending/)
  assert.match(summary, /task_spec/)
  assert.match(summary, /any task or subtask/i)
  assert.match(summary, /task_edit/)
  assert.match(summary, /task_delete/)
  assert.match(summary, /never cancel a batch/i)
})

test("summary explains how to link task items to spec anchors", () => {
  const summary = buildSummary(createEmptyForest())
  assert.match(summary, /#anchor/)
  assert.match(summary, /heading anchor/)
  assert.match(summary, /<a id="task-t2"><\/a>/)
  assert.match(summary, /line anchors? only as a fallback/i)
  assert.match(summary, /GitHub-style slug/i)
  assert.match(summary, /verify (?:that )?the anchor exists/i)
  assert.match(summary, /subtasks? (?:get|have) (?:its|their) own anchor/i)
})

test("summary explains cascading every status change to descendants", () => {
  const summary = buildSummary(createEmptyForest())
  assert.match(summary, /task_start\(id\).*all its descendants in_progress/i)
  assert.match(summary, /task_pending\(id\).*all its descendants pending/i)
  assert.match(summary, /task_done\(id\).*all its descendants done/i)
  assert.match(summary, /task_cancel\(id\) to abandon a task and all its descendants/i)
  assert.match(summary, /task_unarchive\(rootId\).*applies the root's status to all its descendants/i)
  assert.doesNotMatch(summary, /has_open_children/)
})

test("summary tells the agent to link tasks as taskcone markdown links", () => {
  const summary = buildSummary(createEmptyForest())
  assert.match(summary, /\[Task title\]\(taskcone:\/\/task\/t2\)/)
  assert.match(summary, /Never refer to a task only by a bare id or status marker/i)
  assert.match(summary, /opens TaskCone at that task/i)
})

test("summary makes task tracking mandatory without waiting for the user", () => {
  const summary = buildSummary(createEmptyForest())
  assert.match(summary, /mandatory/i)
  assert.match(summary, /without waiting for the user/i)
})

test("empty forest summary offers task_new and does not throw", () => {
  const summary = buildSummary(createEmptyForest())
  assert.match(summary, /No active tasks/)
  assert.match(summary, /task_new/)
})

test("summary shows the current path and open counts", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["t1"]
  forest.tasks = {
    t1: task("t1", "Release", { childIds: ["t2"], status: "in_progress" }),
    t2: task("t2", "Build", { parentId: "t1", childIds: ["t3"], status: "in_progress" }),
    t3: task("t3", "Write tests", { parentId: "t2" }),
  }
  forest.currentTaskId = "t3"
  forest.archivedRootIds = ["t9"]

  const summary = buildSummary(forest)
  assert.match(summary, /t1: Release \(3 open\)/)
  assert.match(summary, /Current: .*t1: Release.*t2: Build.*t3: Write tests/)
  assert.match(summary, /Archived roots: 1/)
})

test("summary scopes current and ownership tags to the calling session", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["t1", "t2", "t3"]
  forest.tasks = {
    t1: task("t1", "Mine", { status: "in_progress", sessionId: "s1" }),
    t2: task("t2", "Theirs", { status: "in_progress", sessionId: "s2" }),
    t3: task("t3", "Shared", { status: "pending", sessionId: null }),
  }
  forest.currentTaskId = "t1"
  forest.currentBySession = { s1: "t1", s2: "t2" }

  const mine = buildSummary(forest, "s1")
  assert.match(mine, /t1: Mine \(1 open\) \[this session\]/)
  assert.match(mine, /t2: Theirs \(1 open\) \[other session\]/)
  assert.match(mine, /t3: Shared \(1 open\) \[shared\]/)
  assert.match(mine, /Current: t1: Mine/)

  const other = buildSummary(forest, "s2")
  assert.match(other, /t1: Mine \(1 open\) \[other session\]/)
  assert.match(other, /t2: Theirs \(1 open\) \[this session\]/)
  assert.match(other, /Current: t2: Theirs/)

  const fresh = buildSummary(forest, "s3")
  assert.match(fresh, /Current: none for this session/)
  assert.doesNotMatch(fresh, /Current: t1/)
})

test("summary tags subagent tasks within and outside the caller session family", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["r1", "r2", "r3", "r4"]
  forest.tasks = {
    r1: task("r1", "Mine", { sessionId: "s1" }),
    r2: task("r2", "My subagent", { sessionId: "sub1" }),
    r3: task("r3", "Other", { sessionId: "s2" }),
    r4: task("r4", "Other subagent", { sessionId: "sub2" }),
  }
  const scopes = {
    s1: { rootId: "s1", isSubagent: false },
    sub1: { rootId: "s1", isSubagent: true },
    s2: { rootId: "s2", isSubagent: false },
    sub2: { rootId: "s2", isSubagent: true },
  }
  const scopeOf = (id: string | null | undefined) =>
    id ? (scopes[id] ?? { rootId: id, isSubagent: false }) : null

  const summary = buildSummary(forest, "s1", scopeOf)
  assert.match(summary, /r1: Mine \(1 open\) \[this session\]/)
  assert.match(summary, /r2: My subagent \(1 open\) \[this session \(subagent\)\]/)
  assert.match(summary, /r3: Other \(1 open\) \[other session\]/)
  assert.match(summary, /r4: Other subagent \(1 open\) \[other session \(subagent\)\]/)
})

test("summary tags parent and sibling tasks as other from a subagent session", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["r1", "r2", "r3", "r4"]
  forest.tasks = {
    r1: task("r1", "Parent", { sessionId: "root" }),
    r2: task("r2", "Mine", { sessionId: "sub" }),
    r3: task("r3", "My child", { sessionId: "grand" }),
    r4: task("r4", "Sibling", { sessionId: "sibling" }),
  }
  const scopes = {
    root: { rootId: "root", isSubagent: false, ancestors: [] },
    sub: { rootId: "root", isSubagent: true, ancestors: ["root"] },
    grand: { rootId: "root", isSubagent: true, ancestors: ["sub", "root"] },
    sibling: { rootId: "root", isSubagent: true, ancestors: ["root"] },
  }
  const scopeOf = (id: string | null | undefined) =>
    id ? (scopes[id] ?? { rootId: id, isSubagent: false, ancestors: [] }) : null

  const summary = buildSummary(forest, "sub", scopeOf)
  assert.match(summary, /r1: Parent \(1 open\) \[other session\]/)
  assert.match(summary, /r2: Mine \(1 open\) \[this session\]/)
  assert.match(summary, /r3: My child \(1 open\) \[this session \(subagent\)\]/)
  assert.match(summary, /r4: Sibling \(1 open\) \[other session \(subagent\)\]/)
})

test("summary shows spec links for open roots and the current task", () => {
  const forest = createEmptyForest()
  forest.rootIds = ["t1"]
  forest.tasks = {
    t1: task("t1", "Release", { status: "in_progress", childIds: ["t2"], spec: "docs/spec.md" }),
    t2: task("t2", "Child", { parentId: "t1", status: "in_progress", spec: "https://example.com/spec" }),
  }
  forest.currentTaskId = "t2"
  const summary = buildSummary(forest)
  assert.match(summary, /t1: Release \(2 open\) \[spec: docs\/spec\.md\]/)
  assert.match(summary, /Current: .*\[spec: https:\/\/example\.com\/spec\]/)
})
