import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createEmptyForest } from "../domain/model.ts"
import { createJsonTaskRepository } from "./jsonTaskRepository.ts"

function setup() {
  const directory = mkdtempSync(join(tmpdir(), "taskcone-"))
  const filePath = join(directory, "tasks.json")
  const repository = createJsonTaskRepository(filePath)
  return { directory, filePath, repository }
}

test("save and load roundtrip the forest", async () => {
  const { repository } = setup()
  const forest = createEmptyForest()
  forest.rootIds.push("t1")
  forest.tasks.t1 = {
    id: "t1",
    title: "Root",
    status: "in_progress",
    parentId: null,
    childIds: [],
    order: 0,
    createdAt: 1,
    updatedAt: 1,
    sessionId: null,
    spec: "docs/spec.md",
  }
  forest.currentTaskId = "t1"
  forest.nextId = 2

  await repository.save(forest)
  assert.deepEqual(await repository.load(), forest)
})

test("missing file yields an empty forest", async () => {
  const { repository } = setup()
  assert.deepEqual(await repository.load(), createEmptyForest())
})

test("corrupted file is renamed to .corrupt-* and yields an empty forest", async () => {
  const { directory, filePath, repository } = setup()
  writeFileSync(filePath, "not json at all", "utf8")

  assert.deepEqual(await repository.load(), createEmptyForest())
  const files = readdirSync(directory)
  assert.equal(files.some((name) => name.startsWith("tasks.json.corrupt-")), true)
  assert.equal(files.includes("tasks.json"), false)
})

test("structurally invalid forest is quarantined like invalid JSON", async () => {
  const { directory, filePath, repository } = setup()
  writeFileSync(filePath, JSON.stringify({ version: 1 }), "utf8")

  assert.deepEqual(await repository.load(), createEmptyForest())
  const files = readdirSync(directory)
  assert.equal(files.some((name) => name.startsWith("tasks.json.corrupt-")), true)
})

test("legacy task without spec loads with spec null", async () => {
  const { filePath, repository } = setup()
  const legacy = {
    version: 1,
    nextId: 2,
    rootIds: ["t1"],
    currentTaskId: "t1",
    archivedRootIds: [],
    tasks: {
      t1: {
        id: "t1",
        title: "Old",
        status: "pending",
        parentId: null,
        childIds: [],
        order: 0,
        createdAt: 0,
        updatedAt: 0,
        sessionId: null,
      },
    },
  }
  writeFileSync(filePath, JSON.stringify(legacy), "utf8")
  const forest = await repository.load()
  assert.equal(forest.tasks.t1?.spec, null)
})

test("a spec of the wrong type quarantines the file", async () => {
  const { directory, filePath, repository } = setup()
  writeFileSync(
    filePath,
    JSON.stringify({
      version: 1,
      nextId: 2,
      rootIds: ["t1"],
      currentTaskId: null,
      archivedRootIds: [],
      tasks: {
        t1: {
          id: "t1",
          title: "Bad",
          status: "pending",
          parentId: null,
          childIds: [],
          order: 0,
          createdAt: 0,
          updatedAt: 0,
          sessionId: null,
          spec: 42,
        },
      },
    }),
    "utf8",
  )
  assert.deepEqual(await repository.load(), createEmptyForest())
  assert.equal(
    readdirSync(directory).some((name) => name.startsWith("tasks.json.corrupt-")),
    true,
  )
})

test("save leaves no temp files behind", async () => {
  const { directory, repository } = setup()
  await repository.save(createEmptyForest())
  assert.deepEqual(readdirSync(directory), ["tasks.json"])
})

test("watch fires after an external write", async () => {
  const { filePath, repository } = setup()
  await repository.save(createEmptyForest())

  let fired = 0
  const unsubscribe = repository.watch(() => {
    fired += 1
  })

  try {
    writeFileSync(filePath, JSON.stringify(createEmptyForest()), "utf8")
    await new Promise((resolve) => setTimeout(resolve, 600))
    assert.equal(fired > 0, true)
  } finally {
    unsubscribe()
  }
})
