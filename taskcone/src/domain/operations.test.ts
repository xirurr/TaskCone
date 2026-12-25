import { test } from "node:test"
import assert from "node:assert/strict"
import {
  createEmptyForest,
  currentTaskIdForSession,
  DomainError,
  type Task,
  type TaskForest,
  type TaskStatus,
} from "./model.ts"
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
} from "./operations.ts"

function task(
  id: string,
  options: {
    title?: string
    parentId?: string | null
    status?: TaskStatus
    childIds?: string[]
    sessionId?: string | null
    spec?: string | null
  } = {},
): Task {
  return {
    id,
    title: options.title ?? `Task ${id}`,
    status: options.status ?? "pending",
    parentId: options.parentId ?? null,
    childIds: options.childIds ?? [],
    order: 0,
    createdAt: 0,
    updatedAt: 0,
    sessionId: options.sessionId ?? null,
    spec: options.spec ?? null,
  }
}

function seed(
  tasks: Task[],
  rootIds: string[],
  currentTaskId: string | null = null,
  archivedRootIds: string[] = [],
): TaskForest {
  return {
    ...createEmptyForest(),
    rootIds,
    currentTaskId,
    archivedRootIds,
    tasks: Object.fromEntries(tasks.map((item) => [item.id, item])),
  }
}

test("newRoot becomes current and in_progress without touching other roots", () => {
  const state = seed([task("old", { status: "done" })], ["old"])
  const next = newRoot(state, { id: "t1", title: "New", now: 10, sessionId: "s1" })

  assert.equal(next.currentTaskId, "t1")
  assert.equal(next.tasks.t1?.status, "in_progress")
  assert.equal(next.tasks.t1?.sessionId, "s1")
  assert.deepEqual(next.rootIds, ["old", "t1"])
  assert.equal(next.tasks.old?.status, "done")
  assert.equal(state.tasks.t1, undefined)
})

test("addTask appends a child under an open parent", () => {
  const state = seed([task("root")], ["root"])
  const next = addTask(state, {
    id: "t1",
    title: "Child",
    parentId: "root",
    now: 1,
    sessionId: null,
  })

  assert.deepEqual(next.tasks.root?.childIds, ["t1"])
  assert.equal(next.tasks.t1?.parentId, "root")
  assert.equal(next.tasks.t1?.status, "pending")
  assert.equal(next.tasks.t1?.order, 0)
})

test("addTask rejects a closed parent", () => {
  const state = seed([task("root", { status: "done" })], ["root"])
  assert.throws(
    () => addTask(state, { id: "t1", title: "Child", parentId: "root", now: 1, sessionId: null }),
    (error) => error instanceof DomainError && error.code === "parent_closed",
  )
})

test("addTask rejects a parent in an archived root", () => {
  const state = seed([task("root", { childIds: ["child"] }), task("child", { parentId: "root" })], ["root"], null, ["root"])
  assert.throws(
    () => addTask(state, { id: "t1", title: "Child", parentId: "child", now: 1, sessionId: null }),
    (error) => error instanceof DomainError && error.code === "archived_root",
  )
})

test("start reopens a done task", () => {
  const state = seed([task("root", { status: "done" })], ["root"])
  const next = start(state, "root", 5)
  assert.equal(next.tasks.root?.status, "in_progress")
  assert.equal(next.currentTaskId, "root")
})

test("start applies in_progress to the task and all descendants", () => {
  const state = seed(
    [
      task("root", { status: "pending", childIds: ["child"] }),
      task("child", { parentId: "root", status: "done", childIds: ["grand"] }),
      task("grand", { parentId: "child", status: "cancelled" }),
    ],
    ["root"],
  )
  const next = start(state, "root", 5)
  assert.equal(next.tasks.root?.status, "in_progress")
  assert.equal(next.tasks.child?.status, "in_progress")
  assert.equal(next.tasks.grand?.status, "in_progress")
  assert.equal(next.tasks.grand?.updatedAt, 5)
  assert.equal(next.currentTaskId, "root")
  assert.equal(state.tasks.child?.status, "done")
})

test("start inside an archived root throws archived_root", () => {
  const state = seed([task("root")], ["root"], null, ["root"])
  assert.throws(
    () => start(state, "root", 5),
    (error) => error instanceof DomainError && error.code === "archived_root",
  )
})

test("done applies done to the task and all descendants", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["child"] }),
      task("child", { parentId: "root", status: "pending", childIds: ["grand"] }),
      task("grand", { parentId: "child", status: "in_progress" }),
    ],
    ["root"],
    "grand",
  )
  const next = done(state, "root", 5)
  assert.equal(next.tasks.root?.status, "done")
  assert.equal(next.tasks.child?.status, "done")
  assert.equal(next.tasks.grand?.status, "done")
  assert.equal(next.tasks.root?.updatedAt, 5)
  assert.equal(next.tasks.child?.updatedAt, 5)
  assert.equal(next.tasks.grand?.updatedAt, 5)
  assert.equal(state.tasks.child?.status, "pending")
  assert.deepEqual(next.archivedRootIds, ["root"])
  assert.equal(next.currentTaskId, null)
})

test("done moves current to the nearest open ancestor", () => {
  const state = seed(
    [
      task("root", { childIds: ["a", "b"] }),
      task("a", { parentId: "root", status: "in_progress" }),
      task("b", { parentId: "root" }),
    ],
    ["root"],
    "a",
  )
  const next = done(state, "a", 5)
  assert.equal(next.tasks.a?.status, "done")
  assert.equal(next.currentTaskId, "root")
  assert.deepEqual(next.archivedRootIds, [])
})

test("closing the root after its descendants archives it and clears current", () => {
  const state = seed(
    [
      task("root", { childIds: ["a", "b"] }),
      task("a", { parentId: "root", status: "done" }),
      task("b", { parentId: "root", status: "in_progress" }),
    ],
    ["root"],
    "b",
  )
  const childrenClosed = done(state, "b", 5)
  const next = done(childrenClosed, "root", 6)
  assert.deepEqual(next.archivedRootIds, ["root"])
  assert.equal(next.currentTaskId, null)
})

test("done cascades through previously cancelled descendants", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["child"] }),
      task("child", { parentId: "root", status: "cancelled", childIds: ["grandchild"] }),
      task("grandchild", { parentId: "child", status: "pending" }),
    ],
    ["root"],
  )
  const next = done(state, "root", 5)
  assert.equal(next.tasks.root?.status, "done")
  assert.equal(next.tasks.child?.status, "done")
  assert.equal(next.tasks.grandchild?.status, "done")
  assert.deepEqual(next.archivedRootIds, ["root"])
})

test("unarchiveRoot rejects a non-root id", () => {
  const state = seed([task("root", { childIds: ["child"] }), task("child", { parentId: "root" })], ["root"])
  assert.throws(
    () => unarchiveRoot(state, "child", 5),
    (error) => error instanceof DomainError && error.code === "not_found",
  )
})

test("newRoot stores a trimmed spec and treats blank as null", () => {
  const state = seed([task("old", { status: "done" })], ["old"])
  const withSpec = newRoot(state, { id: "t1", title: "A", now: 1, sessionId: null, spec: "  docs/spec.md  " })
  assert.equal(withSpec.tasks.t1?.spec, "docs/spec.md")
  const blank = newRoot(state, { id: "t2", title: "B", now: 1, sessionId: null, spec: "   " })
  assert.equal(blank.tasks.t2?.spec, null)
})

test("addTask stores the spec on the child", () => {
  const state = seed([task("root")], ["root"])
  const next = addTask(state, { id: "t1", title: "Child", parentId: "root", now: 1, sessionId: null, spec: "https://example.com/spec" })
  assert.equal(next.tasks.t1?.spec, "https://example.com/spec")
})

test("setSpec trims, updates updatedAt and clears with a blank string", () => {
  const state = seed([task("root")], ["root"])
  const changed = setSpec(state, "root", "  docs/spec.md  ", 7)
  assert.equal(changed.tasks.root?.spec, "docs/spec.md")
  assert.equal(changed.tasks.root?.updatedAt, 7)
  const cleared = setSpec(changed, "root", "   ", 8)
  assert.equal(cleared.tasks.root?.spec, null)
  assert.equal(cleared.tasks.root?.updatedAt, 8)
})

test("setSpec rejects a task in an archived root and unknown tasks", () => {
  const archived = seed([task("root")], ["root"], null, ["root"])
  assert.throws(
    () => setSpec(archived, "root", "docs/spec.md", 5),
    (error) => error instanceof DomainError && error.code === "archived_root",
  )
  assert.throws(
    () => setSpec(archived, "missing", "docs/spec.md", 5),
    (error) => error instanceof DomainError && error.code === "not_found",
  )
})

test("pending returns a started child to pending and moves current to the open parent", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["child"] }),
      task("child", { parentId: "root", status: "in_progress" }),
    ],
    ["root"],
    "child",
  )
  const next = pending(state, "child", 7)
  assert.equal(next.tasks.child?.status, "pending")
  assert.equal(next.tasks.child?.updatedAt, 7)
  assert.equal(next.currentTaskId, "root")
})

test("pending applies pending to the task and all descendants", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["child"] }),
      task("child", { parentId: "root", status: "in_progress", childIds: ["grand"] }),
      task("grand", { parentId: "child", status: "done" }),
    ],
    ["root"],
    "grand",
  )
  const next = pending(state, "child", 7)
  assert.equal(next.tasks.child?.status, "pending")
  assert.equal(next.tasks.grand?.status, "pending")
  assert.equal(next.tasks.grand?.updatedAt, 7)
  assert.equal(next.tasks.root?.status, "in_progress")
  assert.equal(next.currentTaskId, "root")
  assert.equal(state.tasks.grand?.status, "done")
})

test("pending on the current root clears current", () => {
  const state = seed([task("root", { status: "in_progress" })], ["root"], "root")
  const next = pending(state, "root", 7)
  assert.equal(next.tasks.root?.status, "pending")
  assert.equal(next.currentTaskId, null)
})

test("pending reopens a done task without making it current", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["child"] }),
      task("child", { parentId: "root", status: "done" }),
    ],
    ["root"],
    "root",
  )
  const next = pending(state, "child", 7)
  assert.equal(next.tasks.child?.status, "pending")
  assert.equal(next.currentTaskId, "root")
})

test("pending inside an archived root throws archived_root", () => {
  const state = seed(
    [task("root", { childIds: ["child"] }), task("child", { parentId: "root", status: "done" })],
    ["root"],
    null,
    ["root"],
  )
  assert.throws(
    () => pending(state, "child", 5),
    (error) => error instanceof DomainError && error.code === "archived_root",
  )
})

test("pending rejects a child of a closed parent", () => {
  const state = seed(
    [
      task("root", { status: "done", childIds: ["child"] }),
      task("child", { parentId: "root", status: "done" }),
    ],
    ["root"],
  )
  assert.throws(
    () => pending(state, "child", 5),
    (error) => error instanceof DomainError && error.code === "parent_closed",
  )
})

test("cancel applies cancelled to the task and all descendants", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["child"] }),
      task("child", { parentId: "root", status: "in_progress", childIds: ["grandchild"] }),
      task("grandchild", { parentId: "child", status: "pending" }),
    ],
    ["root"],
    "grandchild",
  )
  const next = cancel(state, "root", 5)
  assert.equal(next.tasks.root?.status, "cancelled")
  assert.equal(next.tasks.child?.status, "cancelled")
  assert.equal(next.tasks.grandchild?.status, "cancelled")
  assert.equal(next.tasks.grandchild?.updatedAt, 5)
  assert.equal(state.tasks.child?.status, "in_progress")
  assert.deepEqual(next.archivedRootIds, ["root"])
  assert.equal(next.currentTaskId, null)
})

test("archive hides an unfinished root without cancelling it", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["child"] }),
      task("child", { parentId: "root" }),
    ],
    ["root"],
    "child",
  )
  const next = archiveRoot(state, "root", 5)
  assert.deepEqual(next.archivedRootIds, ["root"])
  assert.equal(next.tasks.root?.status, "in_progress")
  assert.equal(next.tasks.child?.status, "pending")
  assert.equal(next.currentTaskId, null)

  const restored = unarchiveRoot(next, "root", 6)
  assert.deepEqual(restored.archivedRootIds, [])
  assert.equal(restored.tasks.root?.status, "in_progress")
  assert.equal(restored.tasks.child?.status, "in_progress")
  assert.equal(restored.tasks.child?.updatedAt, 6)
  assert.equal(restored.tasks.root?.updatedAt, 0)
  assert.equal(next.tasks.child?.status, "pending")
})

test("unarchiveRoot aligns nested descendants with the root status", () => {
  const state = seed(
    [
      task("root", { status: "done", childIds: ["a"] }),
      task("a", { parentId: "root", status: "cancelled", childIds: ["b"] }),
      task("b", { parentId: "a", status: "pending" }),
    ],
    ["root"],
    null,
    ["root"],
  )
  const next = unarchiveRoot(state, "root", 9)
  assert.equal(next.tasks.root?.status, "done")
  assert.equal(next.tasks.a?.status, "done")
  assert.equal(next.tasks.b?.status, "done")
  assert.equal(next.tasks.a?.updatedAt, 9)
  assert.equal(next.tasks.b?.updatedAt, 9)
  assert.equal(next.tasks.root?.updatedAt, 0)
  assert.equal(state.tasks.a?.status, "cancelled")
})

test("editTask changes title and spec in place, preserves tree and bumps updatedAt", () => {
  const state = seed(
    [
      task("root", { title: "Old", status: "in_progress", childIds: ["child"], spec: "old.md" }),
      task("child", { parentId: "root", title: "Child" }),
    ],
    ["root"],
    "root",
  )
  const next = editTask(state, "root", { title: "New", spec: "  docs/new.md  " }, 9)
  assert.equal(next.tasks.root?.title, "New")
  assert.equal(next.tasks.root?.spec, "docs/new.md")
  assert.equal(next.tasks.root?.updatedAt, 9)
  assert.equal(next.tasks.root?.status, "in_progress")
  assert.deepEqual(next.tasks.root?.childIds, ["child"])
  assert.equal(next.tasks.child?.title, "Child")
  assert.equal(state.tasks.root?.title, "Old")
})

test("editTask supports spec-only edits and clearing spec", () => {
  const state = seed([task("root", { spec: "old.md" })], ["root"])
  const next = editTask(state, "root", { spec: "   " }, 5)
  assert.equal(next.tasks.root?.title, "Task root")
  assert.equal(next.tasks.root?.spec, null)
  assert.equal(next.tasks.root?.updatedAt, 5)
})

test("editTask rejects archived roots and unknown tasks", () => {
  const archived = seed([task("root")], ["root"], null, ["root"])
  assert.throws(
    () => editTask(archived, "root", { title: "X" }, 5),
    (error) => error instanceof DomainError && error.code === "archived_root",
  )
  assert.throws(
    () => editTask(archived, "missing", { title: "X" }, 5),
    (error) => error instanceof DomainError && error.code === "not_found",
  )
})

test("deleteTask removes a leaf from its parent and removes a root from rootIds", () => {
  const state = seed(
    [
      task("root", { childIds: ["a", "b"] }),
      task("a", { parentId: "root" }),
      task("b", { parentId: "root" }),
    ],
    ["root"],
    "b",
  )
  const withoutA = deleteTask(state, "a")
  assert.deepEqual(withoutA.tasks.root?.childIds, ["b"])
  assert.equal(withoutA.tasks.a, undefined)
  assert.equal(withoutA.currentTaskId, "b")

  const withoutRoot = deleteTask(withoutA, "root")
  assert.deepEqual(withoutRoot.rootIds, [])
  assert.equal(withoutRoot.tasks.root, undefined)
  assert.equal(withoutRoot.tasks.b, undefined)
  assert.equal(withoutRoot.currentTaskId, null)
})

test("deleteTask removes the whole subtree and moves current to the nearest open ancestor", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["a", "b"] }),
      task("a", { parentId: "root", status: "in_progress", childIds: ["a1"] }),
      task("a1", { parentId: "a", status: "pending" }),
      task("b", { parentId: "root", status: "pending" }),
    ],
    ["root"],
    "a1",
  )
  const next = deleteTask(state, "a")
  assert.equal(next.tasks.a, undefined)
  assert.equal(next.tasks.a1, undefined)
  assert.deepEqual(next.tasks.root?.childIds, ["b"])
  assert.equal(next.currentTaskId, "root")
})

test("deleteTask rejects archived roots and unknown tasks", () => {
  const archived = seed([task("root")], ["root"], null, ["root"])
  assert.throws(
    () => deleteTask(archived, "root"),
    (error) => error instanceof DomainError && error.code === "archived_root",
  )
  assert.throws(
    () => deleteTask(archived, "missing"),
    (error) => error instanceof DomainError && error.code === "not_found",
  )
})

test("newRoot keeps current pointers of other sessions", () => {
  const state = seed(
    [
      task("a", { status: "in_progress", sessionId: "s1" }),
      task("b", { status: "in_progress", sessionId: "s2" }),
    ],
    ["a", "b"],
  )
  state.currentBySession = { s1: "a", s2: "b" }

  const next = newRoot(state, { id: "t9", title: "New", now: 1, sessionId: "s1" })
  assert.equal(next.tasks.t9?.sessionId, "s1")
  assert.equal(next.currentBySession.s1, "t9")
  assert.equal(next.currentBySession.s2, "b")
  assert.equal(currentTaskIdForSession(next, "s1"), "t9")
  assert.equal(currentTaskIdForSession(next, "s2"), "b")
})

test("start claims the subtree and current pointer for the calling session", () => {
  const state = seed(
    [
      task("r1", { status: "pending", childIds: ["c1"] }),
      task("c1", { parentId: "r1", status: "pending" }),
      task("r2", { status: "in_progress", sessionId: "s2" }),
    ],
    ["r1", "r2"],
  )
  state.currentBySession = { s2: "r2" }

  const next = start(state, "r1", 5, "s1")
  assert.equal(next.tasks.r1?.sessionId, "s1")
  assert.equal(next.tasks.c1?.sessionId, "s1")
  assert.equal(next.tasks.r2?.sessionId, "s2")
  assert.equal(next.currentBySession.s1, "r1")
  assert.equal(next.currentBySession.s2, "r2")
  assert.equal(currentTaskIdForSession(next, "s1"), "r1")
  assert.equal(currentTaskIdForSession(next, "s2"), "r2")
})

test("done moves all session pointers in the closed subtree to the open ancestor", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["a", "b"] }),
      task("a", {
        parentId: "root",
        status: "in_progress",
        childIds: ["g"],
        sessionId: "s1",
      }),
      task("g", { parentId: "a", status: "in_progress", sessionId: "s2" }),
      task("b", { parentId: "root", status: "pending" }),
      task("other", { status: "in_progress", sessionId: "s3" }),
    ],
    ["root", "other"],
  )
  state.currentBySession = { s1: "a", s2: "g", s3: "other" }

  const next = done(state, "a", 5)
  assert.equal(next.currentBySession.s1, "root")
  assert.equal(next.currentBySession.s2, "root")
  assert.equal(next.currentBySession.s3, "other")
})

test("closing a root clears pointers of every session in that root only", () => {
  const state = seed(
    [
      task("r1", { status: "in_progress", childIds: ["c1"] }),
      task("c1", { parentId: "r1", status: "in_progress" }),
      task("r2", { status: "in_progress" }),
    ],
    ["r1", "r2"],
  )
  state.currentBySession = { s1: "r1", s2: "c1", s3: "r2" }

  const next = done(state, "r1", 5)
  assert.deepEqual(next.archivedRootIds, ["r1"])
  assert.equal(next.currentBySession.s1, undefined)
  assert.equal(next.currentBySession.s2, undefined)
  assert.equal(next.currentBySession.s3, "r2")
})

test("pending moves session pointers from the subtree to the nearest open ancestor", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["a"] }),
      task("a", { parentId: "root", status: "in_progress", childIds: ["g"] }),
      task("g", { parentId: "a", status: "pending" }),
    ],
    ["root"],
  )
  state.currentBySession = { s1: "g", s2: "a" }

  const next = pending(state, "a", 7)
  assert.equal(next.currentBySession.s1, "root")
  assert.equal(next.currentBySession.s2, "root")
})

test("delete moves or clears session pointers for the deleted subtree", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["a"] }),
      task("a", { parentId: "root", status: "in_progress", childIds: ["g"] }),
      task("g", { parentId: "a", status: "pending" }),
      task("other", { status: "in_progress" }),
    ],
    ["root", "other"],
  )
  state.currentBySession = { s1: "g", s2: "other" }

  const trimmed = deleteTask(state, "a")
  assert.equal(trimmed.currentBySession.s1, "root")
  assert.equal(trimmed.currentBySession.s2, "other")

  const withoutRoot = deleteTask(trimmed, "root")
  assert.equal(withoutRoot.currentBySession.s1, undefined)
  assert.equal(withoutRoot.currentBySession.s2, "other")
})

test("archive clears pointers of every session in the archived root", () => {
  const state = seed(
    [
      task("root", { status: "in_progress", childIds: ["child"] }),
      task("child", { parentId: "root", status: "in_progress" }),
      task("other", { status: "in_progress" }),
    ],
    ["root", "other"],
  )
  state.currentBySession = { s1: "child", s2: "root", s3: "other" }

  const next = archiveRoot(state, "root", 5)
  assert.equal(next.currentBySession.s1, undefined)
  assert.equal(next.currentBySession.s2, undefined)
  assert.equal(next.currentBySession.s3, "other")
})

test("defaultParent uses the current task of the given session", () => {
  const state = seed(
    [
      task("r1", { status: "in_progress", childIds: ["c1"] }),
      task("c1", { parentId: "r1", status: "in_progress" }),
      task("r2", { status: "in_progress" }),
    ],
    ["r1", "r2"],
  )
  state.currentBySession = { s1: "c1", s2: "r2" }

  assert.equal(defaultParent(state, "s1"), "c1")
  assert.equal(defaultParent(state, "s2"), "r2")
  assert.equal(defaultParent(state, "s3"), null)
})

test("addTask stores the session binding on the child", () => {
  const state = seed([task("root", { sessionId: "s1" })], ["root"])
  const next = addTask(state, {
    id: "t1",
    title: "Child",
    parentId: "root",
    now: 1,
    sessionId: "s2",
  })
  assert.equal(next.tasks.t1?.sessionId, "s2")
})

test("defaultParent prefers current, then the single active root, else null", () => {
  const twoRoots = seed(
    [
      task("r1", { childIds: ["child"] }),
      task("child", { parentId: "r1", status: "in_progress" }),
      task("r2"),
    ],
    ["r1", "r2"],
    "child",
  )
  assert.equal(defaultParent(twoRoots), "child")

  const noCurrent = seed([task("r1"), task("r2")], ["r1", "r2"])
  assert.equal(defaultParent(noCurrent), null)

  const single = seed([task("only")], ["only"])
  assert.equal(defaultParent(single), "only")

  const archived = seed([task("only")], ["only"], null, ["only"])
  assert.equal(defaultParent(archived), null)

  const closedCurrent = seed(
    [task("root", { childIds: ["child"] }), task("child", { parentId: "root", status: "done" })],
    ["root"],
    "child",
  )
  assert.equal(defaultParent(closedCurrent), "root")
})
