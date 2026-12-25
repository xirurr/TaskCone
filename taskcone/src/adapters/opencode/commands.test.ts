import { test } from "node:test"
import assert from "node:assert/strict"
import { createInMemoryRepository } from "../../application/inMemoryRepository.ts"
import { TaskManager } from "../../application/taskManager.ts"
import { registerCommands } from "./commands.ts"

test("commands bind created tasks to the current session", async () => {
  const manager = new TaskManager(createInMemoryRepository(), { now: () => 1 }, { changed() {} })
  const registered: Array<{ name: string; execute: (input: unknown) => Promise<void> }> = []
  const refreshed: string[] = []
  const prompted: unknown[] = []
  const ctx = {
    command: {
      transform: (callback: (editor: { add: (command: unknown) => void }) => void) =>
        callback({ add: (command) => registered.push(command as never) }),
    },
    session: {
      prompt: async (input: unknown) => {
        prompted.push(input)
      },
    },
  }
  registerCommands(ctx as unknown as never, manager, async (sessionID) => {
    refreshed.push(sessionID)
  })

  const newCommand = registered.find((command) => command.name === "task-new")
  const addCommand = registered.find((command) => command.name === "task-add")
  assert.ok(newCommand && addCommand)

  await newCommand.execute({
    sessionID: "s1",
    prompt: { text: "Release" },
    delivery: "instant",
  })
  await addCommand.execute({
    sessionID: "s1",
    prompt: { text: "Build" },
    delivery: "instant",
  })

  const forest = await manager.list()
  assert.equal(forest.tasks.t1?.sessionId, "s1")
  assert.equal(forest.tasks.t2?.parentId, "t1")
  assert.equal(forest.tasks.t2?.sessionId, "s1")
  assert.equal(forest.currentBySession.s1, "t1")
  assert.deepEqual(refreshed, ["s1", "s1"])
  assert.equal(prompted.length, 2)
})
