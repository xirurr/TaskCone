const { test } = require("node:test")
const assert = require("node:assert/strict")
const {
  buildView,
  planReveal,
  planSubtaskParent,
  resolveSelectedId,
  resolveSessionScope,
  sessionCurrentId,
  sessionOwnerBadge,
} = require("./viewModel.js")

function task(id, options = {}) {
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

function emptyForest() {
  return {
    version: 1,
    nextId: 1,
    rootIds: [],
    tasks: {},
    currentTaskId: null,
    archivedRootIds: [],
  }
}

function seededForest() {
  const forest = emptyForest()
  forest.rootIds = ["root", "other", "archived"]
  forest.archivedRootIds = ["archived"]
  forest.currentTaskId = "leaf"
  forest.tasks = {
    root: task("root", { title: "Root", status: "in_progress", childIds: ["child"] }),
    child: task("child", { title: "Child", parentId: "root", childIds: ["leaf"], status: "in_progress" }),
    leaf: task("leaf", { title: "Leaf", parentId: "child", status: "in_progress", spec: "docs/spec.md" }),
    other: task("other", { title: "Other", status: "pending", childIds: ["otherChild"] }),
    otherChild: task("otherChild", { title: "Other child", parentId: "other", status: "done" }),
    archived: task("archived", { title: "Archived", status: "done", childIds: ["archivedChild"] }),
    archivedChild: task("archivedChild", { title: "Old child", parentId: "archived", status: "done" }),
  }
  return forest
}

test("empty forest produces empty view", () => {
  const view = buildView(emptyForest())
  assert.deepEqual(view.path, [])
  assert.equal(view.focusRootId, null)
  assert.deepEqual(view.focusRows, [])
  assert.deepEqual(view.otherRoots, [])
  assert.deepEqual(view.archiveRoots, [])
  assert.deepEqual(view.otherRows, [])
  assert.deepEqual(view.archiveRows, [])
})

test("current path and focus rows describe the subtree of the current root", () => {
  const view = buildView(seededForest())
  assert.deepEqual(view.path.map((node) => node.id), ["root", "child", "leaf"])
  assert.deepEqual(view.path.map((node) => node.title), ["Root", "Child", "Leaf"])
  assert.equal(view.focusRootId, "root")
  assert.deepEqual(view.focusRows.map((row) => row.id), ["root", "child", "leaf"])
  assert.deepEqual(view.focusRows.map((row) => row.depth), [0, 1, 2])
  assert.deepEqual(view.focusRows.map((row) => row.current), [false, false, true])
  assert.equal(view.focusRows[2].status, "in_progress")
  assert.equal(view.focusRows[0].expanded, true)
})

test("session current drives the path, focus, current mark, and row owners", () => {
  const forest = seededForest()
  forest.currentBySession = { s1: "leaf", s2: "otherChild" }
  forest.tasks.root.sessionId = "s1"
  forest.tasks.other.sessionId = "s2"
  forest.tasks.leaf.sessionId = "s1"

  const s2 = buildView(forest, { sessionId: "s2", showOthers: true })
  assert.deepEqual(s2.path.map((node) => node.id), ["other", "otherChild"])
  assert.equal(s2.focusRootId, "other")
  assert.equal(s2.selectedId, "otherChild")
  assert.equal(s2.focusRows.find((row) => row.id === "otherChild").current, true)
  assert.equal(s2.focusRows.find((row) => row.id === "other").sessionId, "s2")
  assert.equal(s2.otherRows.find((row) => row.id === "root").current, false)
  assert.equal(s2.otherRows.find((row) => row.id === "root").sessionId, "s1")
  assert.equal(s2.otherRows.find((row) => row.id === "root").selected, false)
  assert.equal(sessionCurrentId(forest, "s2"), "otherChild")

  const s1 = buildView(forest, { sessionId: "s1" })
  assert.deepEqual(s1.path.map((node) => node.id), ["root", "child", "leaf"])
  assert.equal(s1.selectedId, "leaf")

  const fresh = buildView(forest, { sessionId: "s3" })
  assert.deepEqual(fresh.path, [])
  assert.equal(fresh.selectedId, null)
  assert.equal(sessionCurrentId(forest, "s3"), null)

  const search = buildView(forest, { sessionId: "s3", search: "leaf" })
  assert.equal(search.searchRows.find((row) => row.id === "leaf").current, false)

  const legacy = seededForest()
  delete legacy.currentBySession
  assert.equal(sessionCurrentId(legacy, "s1"), "leaf")
})

test("session scopes resolve the root session and subagent flag", () => {
  const sessions = new Map([
    ["root", { id: "root" }],
    ["sub", { id: "sub", parentId: "root" }],
    ["grand", { id: "grand", parentId: "sub" }],
    ["other", { id: "other" }],
  ])
  const getSession = (id) => sessions.get(id) || null

  assert.deepEqual(resolveSessionScope("root", getSession), {
    sessionId: "root",
    rootId: "root",
    isSubagent: false,
  })
  assert.deepEqual(resolveSessionScope("sub", getSession), {
    sessionId: "sub",
    rootId: "root",
    isSubagent: true,
  })
  assert.deepEqual(resolveSessionScope("grand", getSession), {
    sessionId: "grand",
    rootId: "root",
    isSubagent: true,
  })
  assert.deepEqual(resolveSessionScope("missing", getSession), {
    sessionId: "missing",
    rootId: "missing",
    isSubagent: false,
  })
  assert.equal(resolveSessionScope("", getSession), null)
  assert.equal(resolveSessionScope(null, getSession), null)
})

test("session owner badges distinguish session and subagent families", () => {
  const sessions = new Map([
    ["root", { id: "root" }],
    ["sub", { id: "sub", parentId: "root" }],
    ["other", { id: "other" }],
    ["otherSub", { id: "otherSub", parentId: "other" }],
  ])
  const getSession = (id) => sessions.get(id) || null

  const self = sessionOwnerBadge("root", "root", getSession)
  assert.equal(self.label, "this")
  assert.equal(self.symbol, "■")
  assert.equal(self.kind, "this")
  assert.equal(self.subagent, false)
  assert.match(self.help, /^this — task of this session/)

  const ownSub = sessionOwnerBadge("sub", "root", getSession)
  assert.equal(ownSub.label, "this(subagent)")
  assert.equal(ownSub.symbol, "◆")
  assert.equal(ownSub.kind, "this")
  assert.equal(ownSub.subagent, true)
  assert.match(ownSub.help, /^this\(subagent\) — task of a subagent of this session/)

  const other = sessionOwnerBadge("other", "root", getSession)
  assert.equal(other.label, "other")
  assert.equal(other.symbol, "□")
  assert.equal(other.kind, "other")
  assert.equal(other.subagent, false)
  assert.match(other.help, /^other — task of another session/)

  const otherSub = sessionOwnerBadge("otherSub", "root", getSession)
  assert.equal(otherSub.label, "other(subagent)")
  assert.equal(otherSub.symbol, "◇")
  assert.equal(otherSub.kind, "other")
  assert.equal(otherSub.subagent, true)
  assert.match(otherSub.help, /^other\(subagent\) — task of a subagent of another session/)

  const shared = sessionOwnerBadge(null, "root", getSession)
  assert.equal(shared.label, "shared")
  assert.equal(shared.symbol, "–")
  assert.equal(shared.kind, "shared")
  assert.match(shared.help, /^shared — shared task without a session owner/)

  const unknown = sessionOwnerBadge("unknown", "root", getSession)
  assert.equal(unknown.label, "other")
  assert.equal(unknown.symbol, "□")
})

test("session owner badges from a subagent session treat parent and sibling tasks as other", () => {
  const sessions = new Map([
    ["root", { id: "root" }],
    ["sub", { id: "sub", parentId: "root" }],
    ["grand", { id: "grand", parentId: "sub" }],
    ["sibling", { id: "sibling", parentId: "root" }],
    ["other", { id: "other" }],
    ["otherSub", { id: "otherSub", parentId: "other" }],
  ])
  const getSession = (id) => sessions.get(id) || null

  const own = sessionOwnerBadge("sub", "sub", getSession)
  assert.equal(own.label, "this")
  assert.equal(own.symbol, "■")
  assert.equal(own.subagent, false)

  const ownChild = sessionOwnerBadge("grand", "sub", getSession)
  assert.equal(ownChild.label, "this(subagent)")
  assert.equal(ownChild.symbol, "◆")
  assert.equal(ownChild.subagent, true)

  const parent = sessionOwnerBadge("root", "sub", getSession)
  assert.equal(parent.label, "other")
  assert.equal(parent.symbol, "□")
  assert.equal(parent.subagent, false)

  const sibling = sessionOwnerBadge("sibling", "sub", getSession)
  assert.equal(sibling.label, "other(subagent)")
  assert.equal(sibling.symbol, "◇")
  assert.equal(sibling.subagent, true)

  const otherRoot = sessionOwnerBadge("other", "sub", getSession)
  assert.equal(otherRoot.label, "other")
  assert.equal(otherRoot.symbol, "□")

  const otherSub = sessionOwnerBadge("otherSub", "sub", getSession)
  assert.equal(otherSub.label, "other(subagent)")
  assert.equal(otherSub.symbol, "◇")

  const fromRoot = sessionOwnerBadge("grand", "root", getSession)
  assert.equal(fromRoot.label, "this(subagent)")
  assert.equal(fromRoot.symbol, "◆")
})

test("rows carry the task spec and archived rows keep it", () => {
  const view = buildView(seededForest())
  assert.equal(view.focusRows.find((row) => row.id === "leaf").spec, "docs/spec.md")
  assert.equal(view.focusRows.find((row) => row.id === "root").spec, null)

  const forest = seededForest()
  forest.tasks.archived.spec = "docs/old.md"
  const archivedView = buildView(forest, { showArchive: true })
  assert.equal(archivedView.archiveRows[0].spec, "docs/old.md")
})

test("other roots and archive roots are summarized and collapsed by default", () => {
  const view = buildView(seededForest())
  assert.deepEqual(view.otherRoots.map((root) => root.id), ["other"])
  assert.equal(view.otherRoots[0].openCount, 1)
  assert.deepEqual(view.archiveRoots.map((root) => root.id), ["archived"])
  assert.deepEqual(view.otherRows, [])
  assert.deepEqual(view.archiveRows, [])
})

test("other roots expand on demand with their subtree", () => {
  const collapsed = buildView(seededForest(), { showOthers: true })
  assert.deepEqual(collapsed.otherRows.map((row) => row.id), ["other"])
  assert.equal(collapsed.otherRows[0].expanded, false)

  const expanded = buildView(seededForest(), {
    showOthers: true,
    expanded: new Map([["other", true]]),
  })
  assert.deepEqual(expanded.otherRows.map((row) => row.id), ["other", "otherChild"])
  assert.deepEqual(expanded.otherRows.map((row) => row.depth), [0, 1])
  assert.equal(expanded.otherRows[0].expanded, true)
  assert.equal(expanded.otherRows[1].archived, false)
})

test("archive rows are read-only style rows shown on demand with the archived flag", () => {
  const collapsed = buildView(seededForest(), { showArchive: true })
  assert.deepEqual(collapsed.archiveRows.map((row) => row.id), ["archived"])
  assert.equal(collapsed.archiveRows[0].archived, true)
  assert.equal(collapsed.archiveRows[0].expanded, false)

  const expanded = buildView(seededForest(), {
    showArchive: true,
    expanded: new Map([["archived", true]]),
  })
  assert.deepEqual(expanded.archiveRows.map((row) => row.id), ["archived", "archivedChild"])
  assert.equal(expanded.archiveRows.every((row) => row.archived), true)
})

test("collapsed overrides hide descendants of focus rows", () => {
  const rootCollapsed = buildView(seededForest(), {
    expanded: new Map([["root", false]]),
  })
  assert.deepEqual(rootCollapsed.focusRows.map((row) => row.id), ["root"])
  assert.equal(rootCollapsed.focusRows[0].expanded, false)

  const childCollapsed = buildView(seededForest(), {
    expanded: new Map([["child", false]]),
  })
  assert.deepEqual(childCollapsed.focusRows.map((row) => row.id), ["root", "child"])
  assert.equal(childCollapsed.focusRows[1].expanded, false)
})

test("single remaining root becomes focus when there is no current task", () => {
  const forest = emptyForest()
  forest.rootIds = ["only"]
  forest.tasks = { only: task("only", { status: "pending" }) }
  const view = buildView(forest)
  assert.equal(view.focusRootId, "only")
  assert.deepEqual(view.focusRows.map((row) => row.id), ["only"])
  assert.deepEqual(view.path, [])
})

test("several roots without current task stay in the other roots list", () => {
  const forest = emptyForest()
  forest.rootIds = ["one", "two"]
  forest.tasks = {
    one: task("one", { status: "pending" }),
    two: task("two", { status: "in_progress" }),
  }
  const view = buildView(forest)
  assert.equal(view.focusRootId, null)
  assert.deepEqual(view.otherRoots.map((root) => root.id), ["one", "two"])
  assert.deepEqual(view.focusRows, [])
})

test("search shows matches with ancestor context across active and archived roots", () => {
  const forest = seededForest()
  forest.tasks.archivedChild.title = "Unique archived"

  const byTitle = buildView(forest, { search: "LEAF" })
  assert.deepEqual(byTitle.searchRows.map((row) => row.id), ["root", "child", "leaf"])
  assert.deepEqual(byTitle.searchRows.map((row) => row.context), [true, true, false])
  assert.deepEqual(byTitle.searchRows.map((row) => row.depth), [0, 1, 2])
  assert.equal(byTitle.searchRows.every((row) => row.hasChildren === false), true)

  const archived = buildView(forest, { search: "unique archived" })
  assert.deepEqual(archived.searchRows.map((row) => row.id), ["archived", "archivedChild"])
  assert.equal(archived.searchRows.every((row) => row.archived), true)
  assert.deepEqual(archived.searchRows.map((row) => row.context), [true, false])
})

test("search matches id and spec and is case-insensitive", () => {
  const forest = seededForest()
  forest.tasks.other.spec = "docs/Feature.md"

  const bySpec = buildView(forest, { search: "FEATURE" })
  assert.deepEqual(bySpec.searchRows.map((row) => row.id), ["other"])
  assert.equal(bySpec.searchRows[0].context, false)

  const byId = buildView(forest, { search: "OTHERCHILD" })
  assert.deepEqual(byId.searchRows.map((row) => row.id), ["other", "otherChild"])
  assert.deepEqual(byId.searchRows.map((row) => row.context), [true, false])
})

test("search with no query or no matches returns empty search rows", () => {
  const forest = seededForest()
  assert.deepEqual(buildView(forest).searchRows, [])
  assert.deepEqual(buildView(forest, { search: "   " }).searchRows, [])
  assert.deepEqual(buildView(forest, { search: "zzzz" }).searchRows, [])
})

test("selected task is highlighted in normal and search rows", () => {
  const forest = seededForest()

  const byDefault = buildView(forest, { showOthers: true })
  assert.equal(byDefault.selectedId, "leaf")
  assert.equal(byDefault.focusRows.find((row) => row.id === "leaf").selected, true)
  assert.equal(byDefault.otherRows.find((row) => row.id === "other").selected, false)

  const explicit = buildView(forest, { showOthers: true, selectedId: "other" })
  assert.equal(explicit.selectedId, "other")
  assert.equal(explicit.otherRows.find((row) => row.id === "other").selected, true)
  assert.equal(explicit.focusRows.find((row) => row.id === "leaf").selected, false)

  const searching = buildView(forest, { search: "other", selectedId: "otherChild" })
  assert.equal(searching.selectedId, "otherChild")
  assert.deepEqual(
    searching.searchRows.map((row) => [row.id, row.selected]),
    [
      ["other", false],
      ["otherChild", true],
    ],
  )

  const stale = buildView(forest, { selectedId: "missing" })
  assert.equal(stale.selectedId, "leaf")
})

test("planReveal expands the path and opens the right section", () => {
  const forest = seededForest()

  const focusTask = planReveal(forest, "leaf")
  assert.equal(focusTask.rootId, "root")
  assert.equal(focusTask.archived, false)
  assert.equal(focusTask.section, null)
  assert.deepEqual(focusTask.ancestorIds, ["root", "child"])

  const otherTask = planReveal(forest, "otherChild")
  assert.equal(otherTask.rootId, "other")
  assert.equal(otherTask.archived, false)
  assert.equal(otherTask.section, "showOthers")
  assert.deepEqual(otherTask.ancestorIds, ["other"])

  const archivedTask = planReveal(forest, "archivedChild")
  assert.equal(archivedTask.rootId, "archived")
  assert.equal(archivedTask.archived, true)
  assert.equal(archivedTask.section, "showArchive")
  assert.deepEqual(archivedTask.ancestorIds, ["archived"])

  assert.equal(planReveal(forest, "missing"), null)
})

test("planReveal treats a single root without current task as focus", () => {
  const forest = emptyForest()
  forest.rootIds = ["only"]
  forest.tasks = {
    only: task("only", { status: "pending", childIds: ["child"] }),
    child: task("child", { parentId: "only" }),
  }

  const plan = planReveal(forest, "child")
  assert.equal(plan.section, null)
  assert.deepEqual(plan.ancestorIds, ["only"])
})

test("planSubtaskParent uses the selected open task as the parent", () => {
  const forest = seededForest()

  assert.deepEqual(planSubtaskParent(forest, "child"), { parentId: "child" })
  assert.deepEqual(planSubtaskParent(forest, "other"), { parentId: "other" })
  assert.deepEqual(planSubtaskParent(forest, "missing"), { parentId: null })
  assert.deepEqual(planSubtaskParent(forest, null), { parentId: null })
})

test("planSubtaskParent rejects archived and closed selected tasks", () => {
  const forest = seededForest()

  assert.deepEqual(planSubtaskParent(forest, "archived"), { parentId: null, error: "archived" })
  assert.deepEqual(planSubtaskParent(forest, "archivedChild"), { parentId: null, error: "archived" })
  assert.deepEqual(planSubtaskParent(forest, "otherChild"), { parentId: null, error: "parent_closed" })
})

test("open counts include nested open descendants", () => {
  const forest = seededForest()
  forest.tasks.other.status = "in_progress"
  forest.tasks.otherChild.status = "pending"
  const view = buildView(forest)
  assert.equal(view.otherRoots[0].openCount, 2)
  assert.equal(view.otherRoots[0].hasChildren, true)
})

test("hidden statuses remove rows and lift visible children to the nearest visible ancestor", () => {
  const forest = emptyForest()
  forest.rootIds = ["root"]
  forest.currentTaskId = "doneGrand"
  forest.tasks = {
    root: task("root", {
      status: "in_progress",
      childIds: ["doneChild", "cancelledChild"],
    }),
    doneChild: task("doneChild", {
      status: "done",
      parentId: "root",
      childIds: ["doneGrand"],
    }),
    doneGrand: task("doneGrand", {
      status: "in_progress",
      parentId: "doneChild",
    }),
    cancelledChild: task("cancelledChild", {
      status: "cancelled",
      parentId: "root",
      childIds: ["cancelledGrand"],
    }),
    cancelledGrand: task("cancelledGrand", {
      status: "pending",
      parentId: "cancelledChild",
    }),
  }

  const view = buildView(forest, { hiddenStatuses: new Set(["done"]) })
  assert.deepEqual(
    view.focusRows.map((row) => [row.id, row.depth]),
    [
      ["root", 0],
      ["doneGrand", 1],
      ["cancelledChild", 1],
      ["cancelledGrand", 2],
    ],
  )
  assert.equal(view.focusRows.some((row) => row.id === "doneChild"), false)
  assert.equal(view.focusRows[0].hasChildren, true)
  assert.equal(view.visibleTaskCount, 4)

  const closedHidden = buildView(forest, { hiddenStatuses: ["done", "cancelled"] })
  assert.deepEqual(
    closedHidden.focusRows.map((row) => [row.id, row.depth]),
    [
      ["root", 0],
      ["doneGrand", 1],
      ["cancelledGrand", 1],
    ],
  )
  assert.deepEqual(closedHidden.path.map((node) => node.id), ["root", "doneChild", "doneGrand"])
})

test("hidden focus root keeps the path and shows promoted visible descendants", () => {
  const forest = emptyForest()
  forest.rootIds = ["root"]
  forest.currentTaskId = "child"
  forest.tasks = {
    root: task("root", { status: "done", childIds: ["child"] }),
    child: task("child", { status: "in_progress", parentId: "root", childIds: ["grand"] }),
    grand: task("grand", { status: "pending", parentId: "child" }),
  }

  const view = buildView(forest, { hiddenStatuses: ["done"] })
  assert.equal(view.focusRootId, "root")
  assert.deepEqual(view.path.map((node) => node.id), ["root", "child"])
  assert.deepEqual(
    view.focusRows.map((row) => [row.id, row.depth]),
    [
      ["child", 0],
      ["grand", 1],
    ],
  )
})

test("hidden roots promote visible descendants into other roots and archive", () => {
  const forest = emptyForest()
  forest.rootIds = ["focus", "otherHidden", "other", "archivedHidden"]
  forest.archivedRootIds = ["archivedHidden"]
  forest.currentTaskId = "focus"
  forest.tasks = {
    focus: task("focus", { status: "in_progress" }),
    otherHidden: task("otherHidden", { status: "done", childIds: ["promoted"] }),
    promoted: task("promoted", { status: "pending", parentId: "otherHidden" }),
    other: task("other", { status: "pending" }),
    archivedHidden: task("archivedHidden", { status: "cancelled", childIds: ["archivedPromoted"] }),
    archivedPromoted: task("archivedPromoted", { status: "pending", parentId: "archivedHidden" }),
  }

  const view = buildView(forest, {
    hiddenStatuses: ["done", "cancelled"],
    showOthers: true,
    showArchive: true,
  })
  assert.deepEqual(view.focusRows.map((row) => row.id), ["focus"])
  assert.deepEqual(view.otherRoots.map((root) => root.id), ["promoted", "other"])
  assert.deepEqual(view.archiveRoots.map((root) => root.id), ["archivedPromoted"])
  assert.deepEqual(view.otherRows.map((row) => [row.id, row.depth]), [["promoted", 0], ["other", 0]])
  assert.deepEqual(view.archiveRows.map((row) => row.id), ["archivedPromoted"])
  assert.equal(view.archiveRows[0].archived, true)
})

test("search skips hidden statuses and shows only visible ancestor context", () => {
  const forest = emptyForest()
  forest.rootIds = ["root"]
  forest.tasks = {
    root: task("root", { status: "in_progress", childIds: ["done"] }),
    done: task("done", { status: "done", parentId: "root", childIds: ["leaf"] }),
    leaf: task("leaf", { status: "pending", title: "Unique leaf", parentId: "done" }),
  }

  const unfiltered = buildView(forest, { search: "unique" })
  assert.deepEqual(unfiltered.searchRows.map((row) => row.id), ["root", "done", "leaf"])

  const filtered = buildView(forest, { search: "unique", hiddenStatuses: ["done"] })
  assert.deepEqual(
    filtered.searchRows.map((row) => [row.id, row.depth, row.context]),
    [
      ["root", 0, true],
      ["leaf", 1, false],
    ],
  )
  assert.deepEqual(filtered.searchRows.map((row) => row.status), ["in_progress", "pending"])

  const hiddenMatch = buildView(forest, { search: "done", hiddenStatuses: ["done"] })
  assert.equal(hiddenMatch.searchRows.some((row) => row.id === "done"), false)
})

test("hidden selection resolves to the nearest visible ancestor or clears", () => {
  const forest = emptyForest()
  forest.rootIds = ["root"]
  forest.currentTaskId = "grand"
  forest.tasks = {
    root: task("root", { status: "done", childIds: ["child"] }),
    child: task("child", { status: "in_progress", parentId: "root", childIds: ["grand"] }),
    grand: task("grand", { status: "pending", parentId: "child" }),
  }

  const childHidden = buildView(forest, { hiddenStatuses: ["in_progress"], selectedId: "child" })
  assert.equal(childHidden.selectedId, "root")
  assert.equal(childHidden.focusRows.find((row) => row.id === "root").selected, true)

  const grandHidden = buildView(forest, { hiddenStatuses: ["pending"], selectedId: "grand" })
  assert.equal(grandHidden.selectedId, "child")
  assert.equal(grandHidden.focusRows.find((row) => row.id === "child").selected, true)

  const allAncestorsHidden = buildView(forest, {
    hiddenStatuses: ["pending", "in_progress", "done", "cancelled"],
    selectedId: "grand",
  })
  assert.equal(allAncestorsHidden.selectedId, null)
  assert.equal(allAncestorsHidden.visibleTaskCount, 0)

  assert.equal(resolveSelectedId(forest, "grand", new Set(["done"])), "grand")
  assert.equal(resolveSelectedId(forest, "grand", new Set(["pending"])), "child")
})
