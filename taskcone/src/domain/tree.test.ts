import { test } from "node:test"
import assert from "node:assert/strict"
import { createEmptyForest, type Task, type TaskForest, type TaskStatus } from "./model.ts"
import { activeRoots, isComplete, isOpen, pathTo, subtreeIds } from "./tree.ts"

function task(
  id: string,
  options: { parentId?: string | null; status?: TaskStatus; childIds?: string[] } = {},
): Task {
  return {
    id,
    title: `Task ${id}`,
    status: options.status ?? "pending",
    parentId: options.parentId ?? null,
    childIds: options.childIds ?? [],
    order: 0,
    createdAt: 0,
    updatedAt: 0,
    sessionId: null,
    spec: null,
  }
}

function forest(
  tasks: Task[],
  rootIds: string[],
  archivedRootIds: string[] = [],
): TaskForest {
  return {
    ...createEmptyForest(),
    rootIds,
    archivedRootIds,
    tasks: Object.fromEntries(tasks.map((item) => [item.id, item])),
  }
}

test("isOpen only treats pending and in_progress as open", () => {
  assert.equal(isOpen("pending"), true)
  assert.equal(isOpen("in_progress"), true)
  assert.equal(isOpen("done"), false)
  assert.equal(isOpen("cancelled"), false)
})

test("subtreeIds includes the task and all descendants", () => {
  const state = forest(
    [
      task("root", { childIds: ["a", "b"] }),
      task("a", { parentId: "root", childIds: ["a1"] }),
      task("a1", { parentId: "a" }),
      task("b", { parentId: "root" }),
    ],
    ["root"],
  )
  assert.deepEqual(subtreeIds(state, "a").sort(), ["a", "a1"])
  assert.deepEqual(subtreeIds(state, "root").sort(), ["a", "a1", "b", "root"])
})

test("isComplete requires the whole subtree closed", () => {
  const done = forest(
    [
      task("root", { status: "done", childIds: ["a"] }),
      task("a", { parentId: "root", status: "done", childIds: ["a1"] }),
      task("a1", { parentId: "a", status: "cancelled" }),
    ],
    ["root"],
  )
  assert.equal(isComplete(done, "root"), true)

  const open = forest(
    [
      task("root", { status: "done", childIds: ["a"] }),
      task("a", { parentId: "root", status: "done", childIds: ["a1"] }),
      task("a1", { parentId: "a", status: "pending" }),
    ],
    ["root"],
  )
  assert.equal(isComplete(open, "root"), false)
})

test("activeRoots excludes archived and fully closed roots", () => {
  const state = forest(
    [
      task("archived", { childIds: ["archivedChild"] }),
      task("archivedChild", { parentId: "archived" }),
      task("closed", { status: "done", childIds: ["closedChild"] }),
      task("closedChild", { parentId: "closed", status: "done" }),
      task("cancelledRoot", { status: "cancelled", childIds: ["openChild"] }),
      task("openChild", { parentId: "cancelledRoot" }),
    ],
    ["archived", "closed", "cancelledRoot"],
    ["archived"],
  )
  assert.deepEqual(activeRoots(state), ["cancelledRoot"])
})

test("pathTo returns the root-to-leaf chain", () => {
  const state = forest(
    [
      task("root", { childIds: ["child"] }),
      task("child", { parentId: "root", childIds: ["leaf"] }),
      task("leaf", { parentId: "child" }),
    ],
    ["root"],
  )
  assert.deepEqual(pathTo(state, "leaf"), ["root", "child", "leaf"])
  assert.deepEqual(pathTo(state, "root"), ["root"])
})
