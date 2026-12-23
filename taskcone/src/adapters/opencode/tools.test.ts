import { test } from "node:test"
import assert from "node:assert/strict"
import { createInMemoryRepository } from "../../application/inMemoryRepository.ts"
import { TaskManager } from "../../application/taskManager.ts"
import { registerTools } from "./tools.ts"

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
