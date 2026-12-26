import { test } from "node:test"
import assert from "node:assert/strict"
import { createInMemoryRepository } from "../../application/inMemoryRepository.ts"
import { createSessionScopeResolver } from "../../application/sessionScope.ts"
import { TaskManager } from "../../application/taskManager.ts"
import { registerTools } from "./tools.ts"

test("tools bind tasks and render current state for the calling session", async () => {
  const manager = new TaskManager(createInMemoryRepository(), { now: () => 1 }, { changed() {} })
  const registered: Array<{ name: string; execute: (input: unknown, context: unknown) => Promise<unknown> }> = []
  const refreshed: string[] = []
  const ctx = {
    tool: {
      transform: (callback: (editor: { add: (tool: unknown) => void }) => void) =>
        callback({ add: (tool) => registered.push(tool as never) }),
    },
  }
  registerTools(ctx as unknown as never, manager, async (sessionID) => {
    refreshed.push(sessionID)
  })

  const newTool = registered.find((tool) => tool.name === "task_new")
  const startTool = registered.find((tool) => tool.name === "task_start")
  assert.ok(newTool && startTool)

  const first = await newTool.execute({ title: "Mine" }, { sessionID: "s1" })
  assert.match(JSON.stringify(first), /\(current, this session\)/)
  const second = await newTool.execute({ title: "Theirs" }, { sessionID: "s2" })
  const secondText = JSON.stringify(second)
  assert.match(secondText, /t1 Mine \(other session\)/)
  assert.match(secondText, /t2 Theirs \(current, this session\)/)

  const started = await startTool.execute({ id: "t1" }, { sessionID: "s2" })
  assert.match(JSON.stringify(started), /t1 Mine \(current, this session\)/)
  const forest = await manager.list()
  assert.equal(forest.tasks.t1?.sessionId, "s2")
  assert.equal(forest.currentBySession.s2, "t1")
  assert.deepEqual(refreshed, ["s1", "s2", "s2"])
})

test("task_list tags subagent tasks in the caller session family", async () => {
  const manager = new TaskManager(createInMemoryRepository(), { now: () => 1 }, { changed() {} })
  const root = await manager.newTask({ title: "Root", sessionId: "root" })
  await manager.addSubtask({ title: "Delegated", parentId: root.id, sessionId: "sub" })
  await manager.newTask({ title: "Elsewhere", sessionId: "other" })

  const registered: Array<{ name: string; execute: (input: unknown, context: unknown) => Promise<unknown> }> = []
  const ctx = {
    tool: {
      transform: (callback: (editor: { add: (tool: unknown) => void }) => void) =>
        callback({ add: (tool) => registered.push(tool as never) }),
    },
  }
  const sessions = new Map<string, { parentID?: string }>([
    ["root", {}],
    ["sub", { parentID: "root" }],
    ["other", {}],
  ])
  const scopeResolver = createSessionScopeResolver(async (sessionId) => sessions.get(sessionId) ?? null)
  registerTools(ctx as unknown as never, manager, async () => {}, (forest, sessionId) =>
    scopeResolver.lookup(forest, sessionId),
  )

  const listTool = registered.find((tool) => tool.name === "task_list")
  assert.ok(listTool)
  const result = await listTool.execute({}, { sessionID: "root" })
  const content = JSON.stringify(result)
  assert.match(content, /t1 Root \(current, this session\)/)
  assert.match(content, /t2 Delegated \(subagent of this session\)/)
  assert.match(content, /t3 Elsewhere \(other session\)/)
})

test("task_done and task_cancel cascade statuses to descendants", async () => {
  const manager = new TaskManager(createInMemoryRepository(), { now: () => 1 }, { changed() {} })
  const root = await manager.newTask({ title: "Root" })
  await manager.addSubtask({ title: "Child", parentId: root.id })

  const registered: Array<{ name: string; execute: (input: unknown, context: unknown) => Promise<unknown> }> = []
  const ctx = {
    tool: {
      transform: (callback: (editor: { add: (tool: unknown) => void }) => void) =>
        callback({ add: (tool) => registered.push(tool as never) }),
    },
  }
  registerTools(ctx as unknown as never, manager, async () => {})

  const doneTool = registered.find((tool) => tool.name === "task_done")
  const cancelTool = registered.find((tool) => tool.name === "task_cancel")
  assert.ok(doneTool && cancelTool)

  const result = await doneTool.execute({ id: root.id }, { sessionID: "s1" })
  assert.match(JSON.stringify(result), /\[done\] t2 Child/)
  let forest = await manager.list()
  assert.equal(forest.tasks[root.id]?.status, "done")
  assert.equal(forest.tasks.t2?.status, "done")

  const secondRoot = await manager.newTask({ title: "Second" })
  const secondChild = await manager.addSubtask({ title: "Second child", parentId: secondRoot.id })
  await cancelTool.execute({ id: secondRoot.id }, { sessionID: "s1" })
  forest = await manager.list()
  assert.equal(forest.tasks[secondRoot.id]?.status, "cancelled")
  assert.equal(forest.tasks[secondChild.id]?.status, "cancelled")
})
