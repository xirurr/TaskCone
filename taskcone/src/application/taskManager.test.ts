import { test } from "node:test"
import assert from "node:assert/strict"
import { DomainError } from "../domain/model.ts"
import { createInMemoryRepository } from "./inMemoryRepository.ts"
import { TaskManager } from "./taskManager.ts"

function setup() {
  const repository = createInMemoryRepository()
  const changes: string[] = []
  const manager = new TaskManager(repository, { now: () => 42 }, {
    changed: () => changes.push("changed"),
  })
  return { repository, manager, changes }
}

test("newTask persists a root and emits changed", async () => {
  const { repository, manager, changes } = setup()
  const root = await manager.newTask({ title: "Release", sessionId: "s1" })

  assert.equal(root.id, "t1")
  assert.equal(root.status, "in_progress")

  const forest = await repository.load()
  assert.equal(forest.currentTaskId, "t1")
  assert.equal(forest.nextId, 2)
  assert.equal(forest.tasks.t1?.title, "Release")
  assert.deepEqual(changes, ["changed"])
})

test("newTask keeps a separate current task and owner per session", async () => {
  const { repository, manager } = setup()
  const first = await manager.newTask({ title: "One", sessionId: "s1" })
  const second = await manager.newTask({ title: "Two", sessionId: "s2" })

  const forest = await repository.load()
  assert.equal(forest.tasks[first.id]?.sessionId, "s1")
  assert.equal(forest.tasks[second.id]?.sessionId, "s2")
  assert.deepEqual(forest.currentBySession, { s1: first.id, s2: second.id })
})

test("addSubtask uses the current task of the calling session as parent", async () => {
  const { manager } = setup()
  const one = await manager.newTask({ title: "One", sessionId: "s1" })
  const two = await manager.newTask({ title: "Two", sessionId: "s2" })

  const childOne = await manager.addSubtask({ title: "Child one", sessionId: "s1" })
  const childTwo = await manager.addSubtask({ title: "Child two", sessionId: "s2" })

  assert.equal(childOne.parentId, one.id)
  assert.equal(childOne.sessionId, "s1")
  assert.equal(childTwo.parentId, two.id)
  assert.equal(childTwo.sessionId, "s2")
})

test("start with a session claims the subtree and its own current pointer", async () => {
  const { repository, manager } = setup()
  const root = await manager.newTask({ title: "Root", sessionId: "s1" })
  const child = await manager.addSubtask({ title: "Child", sessionId: "s1" })
  const other = await manager.newTask({ title: "Other", sessionId: "s2" })

  await manager.start(child.id, "s2")
  const forest = await repository.load()
  assert.equal(forest.tasks[child.id]?.sessionId, "s2")
  assert.equal(forest.currentBySession.s2, child.id)
  assert.equal(forest.currentBySession.s1, root.id)
  assert.equal(forest.tasks[other.id]?.status, "in_progress")
})

test("addSubtask without an active root fails parent_required", async () => {
  const { manager } = setup()
  await assert.rejects(manager.addSubtask({ title: "Child" }), (error) => {
    return error instanceof DomainError && error.code === "parent_required"
  })
})

test("addSubtask with several active roots and no current task fails parent_required", async () => {
  const { repository, manager } = setup()
  await manager.newTask({ title: "One" })
  await manager.newTask({ title: "Two" })

  const forest = await repository.load()
  forest.currentTaskId = null
  await repository.save(forest)

  await assert.rejects(manager.addSubtask({ title: "Child" }), (error) => {
    return error instanceof DomainError && error.code === "parent_required"
  })
})

test("addSubtask uses the current task as parent and allocates ids", async () => {
  const { manager } = setup()
  const root = await manager.newTask({ title: "Root" })
  const child = await manager.addSubtask({ title: "Child" })

  assert.equal(child.parentId, root.id)
  assert.equal(child.id, "t2")

  const second = await manager.addSubtask({ title: "Second" })
  assert.equal(second.id, "t3")
})

test("done emits changed and archives a completed root", async () => {
  const { repository, manager, changes } = setup()
  const root = await manager.newTask({ title: "Root" })
  const child = await manager.addSubtask({ title: "Child" })

  await manager.done(child.id)
  await manager.done(root.id)

  const forest = await repository.load()
  assert.deepEqual(forest.archivedRootIds, [root.id])
  assert.equal(forest.currentTaskId, null)
  assert.deepEqual(changes, ["changed", "changed", "changed", "changed"])
})

test("pending returns a started task to pending and emits changed", async () => {
  const { repository, manager, changes } = setup()
  const root = await manager.newTask({ title: "Root" })
  const child = await manager.addSubtask({ title: "Child" })
  await manager.start(child.id)

  await manager.pending(child.id)

  const forest = await repository.load()
  assert.equal(forest.tasks[child.id]?.status, "pending")
  assert.equal(forest.currentTaskId, root.id)
  assert.deepEqual(changes, ["changed", "changed", "changed", "changed"])
})

test("newTask, addSubtask and setSpec persist spec changes and emit changed", async () => {
  const { repository, manager, changes } = setup()
  const root = await manager.newTask({ title: "Root", spec: " docs/spec.md " })
  assert.equal(root.spec, "docs/spec.md")
  const child = await manager.addSubtask({ title: "Child", spec: " https://example.com/spec " })
  assert.equal(child.spec, "https://example.com/spec")

  await manager.setSpec(child.id, "docs/child.md")
  await manager.setSpec(child.id, "")

  const forest = await repository.load()
  assert.equal(forest.tasks[root.id]?.spec, "docs/spec.md")
  assert.equal(forest.tasks[child.id]?.spec, null)
  assert.equal(changes.length, 4)
})

test("edit renames and relinks a task in place without touching children", async () => {
  const { repository, manager, changes } = setup()
  const root = await manager.newTask({ title: "Root" })
  const child = await manager.addSubtask({ title: "Child" })
  await manager.edit(child.id, { title: "  Renamed  ", spec: "docs/spec.md" })

  const forest = await repository.load()
  assert.equal(forest.tasks[child.id]?.title, "Renamed")
  assert.equal(forest.tasks[child.id]?.spec, "docs/spec.md")
  assert.equal(forest.tasks[child.id]?.parentId, root.id)
  assert.equal(forest.rootIds.length, 1)
  assert.equal(changes.length, 3)
})

test("edit rejects empty titles and empty patches", async () => {
  const { manager } = setup()
  const root = await manager.newTask({ title: "Root" })
  await assert.rejects(manager.edit(root.id, { title: "   " }), /title_required/)
  await assert.rejects(manager.edit(root.id, {}), /nothing_to_update/)
})

test("delete removes the task subtree and emits changed", async () => {
  const { repository, manager, changes } = setup()
  const root = await manager.newTask({ title: "Root" })
  const child = await manager.addSubtask({ title: "Child" })
  await manager.delete(child.id)
  const forest = await repository.load()
  assert.equal(forest.tasks[child.id], undefined)
  assert.deepEqual(forest.tasks[root.id]?.childIds, [])

  await manager.delete(root.id)
  const empty = await repository.load()
  assert.deepEqual(empty.rootIds, [])
  assert.equal(empty.tasks[root.id], undefined)
  assert.equal(empty.currentTaskId, null)
  assert.equal(changes.length, 4)
})

test("every mutation is persisted before the sink fires", async () => {
  const repository = createInMemoryRepository()
  let seenRoot = false
  const manager = new TaskManager(repository, { now: () => 1 }, {
    changed: () => {
      void repository.load().then((forest) => {
        seenRoot = forest.rootIds.includes("t1")
      })
    },
  })

  await manager.newTask({ title: "Root" })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(seenRoot, true)
})

test("list returns the current forest", async () => {
  const { manager } = setup()
  await manager.newTask({ title: "Root" })
  const forest = await manager.list()
  assert.deepEqual(forest.rootIds, ["t1"])
})

test("concurrent newTask calls keep both roots and unique ids", async () => {
  const { manager } = setup()
  const [first, second] = await Promise.all([
    manager.newTask({ title: "A" }),
    manager.newTask({ title: "B" }),
  ])

  assert.notEqual(first.id, second.id)
  const forest = await manager.list()
  assert.equal(forest.rootIds.length, 2)
  assert.equal(forest.nextId, 3)
})

test("empty titles are rejected", async () => {
  const { manager } = setup()
  await assert.rejects(manager.newTask({ title: "   " }))
})
