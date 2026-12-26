import { test } from "node:test"
import assert from "node:assert/strict"
import { createEmptyForest, type Task } from "../domain/model.ts"
import { createSessionScopeResolver, fallbackScopeLookup } from "./sessionScope.ts"

function task(id: string, sessionId: string | null): Task {
  return {
    id,
    title: `Task ${id}`,
    status: "pending",
    parentId: null,
    childIds: [],
    order: 0,
    createdAt: 0,
    updatedAt: 0,
    sessionId,
    spec: null,
  }
}

test("session scope resolver walks parentID chains and marks descendants as subagents", async () => {
  const sessions = new Map<string, { parentID?: string } | Error>([
    ["root", {}],
    ["sub", { parentID: "root" }],
    ["grand", { parentID: "sub" }],
    ["orphan", { parentID: "ghost" }],
    ["broken", new Error("lookup failed")],
  ])
  const resolver = createSessionScopeResolver(async (sessionId) => {
    const value = sessions.get(sessionId)
    if (value instanceof Error) throw value
    return value ?? null
  })

  assert.deepEqual(await resolver.resolve("root"), {
    rootId: "root",
    isSubagent: false,
    ancestors: [],
  })
  assert.deepEqual(await resolver.resolve("sub"), {
    rootId: "root",
    isSubagent: true,
    ancestors: ["root"],
  })
  assert.deepEqual(await resolver.resolve("grand"), {
    rootId: "root",
    isSubagent: true,
    ancestors: ["sub", "root"],
  })
  assert.deepEqual(await resolver.resolve("orphan"), {
    rootId: "ghost",
    isSubagent: true,
    ancestors: ["ghost"],
  })
  assert.deepEqual(await resolver.resolve("missing"), {
    rootId: "missing",
    isSubagent: false,
    ancestors: [],
  })
  assert.deepEqual(await resolver.resolve("broken"), {
    rootId: "broken",
    isSubagent: false,
    ancestors: [],
  })
})

test("session scope lookup resolves the caller and every task session", async () => {
  const sessions = new Map<string, { parentID?: string }>([
    ["root", {}],
    ["sub", { parentID: "root" }],
    ["other", {}],
    ["otherSub", { parentID: "other" }],
  ])
  const calls: string[] = []
  const resolver = createSessionScopeResolver(async (sessionId) => {
    calls.push(sessionId)
    return sessions.get(sessionId) ?? null
  })
  const forest = createEmptyForest()
  forest.rootIds = ["t1"]
  forest.tasks = {
    t1: task("t1", "sub"),
    t2: task("t2", "root"),
    t3: task("t3", "otherSub"),
    t4: task("t4", null),
  }

  const lookup = await resolver.lookup(forest, "root")
  assert.deepEqual(lookup("root"), { rootId: "root", isSubagent: false, ancestors: [] })
  assert.deepEqual(lookup("sub"), { rootId: "root", isSubagent: true, ancestors: ["root"] })
  assert.deepEqual(lookup("otherSub"), {
    rootId: "other",
    isSubagent: true,
    ancestors: ["other"],
  })
  assert.deepEqual(lookup("unknown"), { rootId: "unknown", isSubagent: false, ancestors: [] })
  assert.equal(lookup(null), null)
  assert.equal(calls.includes("sub"), true)
  assert.equal(calls.includes("otherSub"), true)
})

test("fallbackScopeLookup uses raw session ids without parent data", () => {
  assert.equal(fallbackScopeLookup(null), null)
  assert.equal(fallbackScopeLookup(""), null)
  assert.deepEqual(fallbackScopeLookup("s1"), {
    rootId: "s1",
    isSubagent: false,
    ancestors: [],
  })
})
