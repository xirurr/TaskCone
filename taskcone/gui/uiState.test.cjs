const { test } = require("node:test")
const assert = require("node:assert/strict")
const {
  clearHiddenStatuses,
  getDirectoryState,
  normalizeStore,
  revealInStore,
  setExpanded,
  setStatusHidden,
  toggleSection,
} = require("./uiState.js")

test("missing or malformed store yields default state", () => {
  for (const value of [null, undefined, [], "bad", 42]) {
    const state = getDirectoryState(value, "C:/Project")
    assert.equal(state.expanded.size, 0)
    assert.equal(state.showOthers, false)
    assert.equal(state.showArchive, false)
    assert.equal(state.hiddenStatuses.size, 0)
  }
})

test("normalizeStore keeps valid directories and drops invalid fields", () => {
  const normalized = normalizeStore({
    good: {
      expanded: { t1: false, t2: true, t3: "yes" },
      showOthers: true,
      showArchive: 1,
      hiddenStatuses: ["done", "bogus", "pending", "pending"],
    },
    bad: "nope",
  })
  assert.deepEqual(normalized, {
    good: {
      expanded: { t1: false, t2: true },
      showOthers: true,
      showArchive: false,
      hiddenStatuses: ["pending", "done"],
    },
  })
})

test("setExpanded persists per task and per directory without mutating input", () => {
  const original = {
    "C:/A": { expanded: { t1: false }, showOthers: true, showArchive: false, hiddenStatuses: [] },
  }
  const next = setExpanded(original, "C:/A", "t2", true)
  assert.deepEqual(next["C:/A"], {
    expanded: { t1: false, t2: true },
    showOthers: true,
    showArchive: false,
    hiddenStatuses: [],
  })
  assert.deepEqual(original["C:/A"].expanded, { t1: false })

  const other = setExpanded(next, "C:/B", "t9", false)
  assert.deepEqual(other["C:/A"], next["C:/A"])
  assert.deepEqual(other["C:/B"], {
    expanded: { t9: false },
    showOthers: false,
    showArchive: false,
    hiddenStatuses: [],
  })
})

test("revealInStore expands ancestors and opens the needed section", () => {
  const original = {
    "C:/A": {
      expanded: { root: false, other: false },
      showOthers: false,
      showArchive: false,
      hiddenStatuses: ["cancelled"],
    },
    "C:/B": { expanded: { t9: false }, showOthers: true, showArchive: false, hiddenStatuses: [] },
  }

  const next = revealInStore(original, "C:/A", {
    ancestorIds: ["root", "child"],
    section: "showOthers",
  })
  assert.deepEqual(next["C:/A"], {
    expanded: { root: true, other: false, child: true },
    showOthers: true,
    showArchive: false,
    hiddenStatuses: ["cancelled"],
  })
  assert.deepEqual(next["C:/B"], original["C:/B"])
  assert.equal(original["C:/A"].expanded.root, false)

  const archived = revealInStore(next, "C:/A", { ancestorIds: [], section: "showArchive" })
  assert.equal(archived["C:/A"].showArchive, true)
  assert.equal(archived["C:/A"].showOthers, true)
})

test("toggleSection flips only the chosen section in the chosen directory", () => {
  const store = setExpanded({}, "C:/A", "t1", false)
  const opened = toggleSection(store, "C:/A", "showOthers")
  assert.equal(getDirectoryState(opened, "C:/A").showOthers, true)
  assert.equal(getDirectoryState(opened, "C:/A").showArchive, false)
  assert.deepEqual(getDirectoryState(opened, "C:/A").expanded.get("t1"), false)

  const archived = toggleSection(opened, "C:/A", "showArchive")
  assert.equal(getDirectoryState(archived, "C:/A").showArchive, true)
  assert.equal(getDirectoryState(toggleSection(archived, "C:/A", "showArchive"), "C:/A").showArchive, false)
  assert.equal(getDirectoryState(archived, "C:/B").showOthers, false)
})

test("hidden statuses are persisted per directory and can be cleared", () => {
  let store = setStatusHidden({}, "C:/A", "cancelled", true)
  store = setStatusHidden(store, "C:/A", "pending", true)
  assert.deepEqual(store["C:/A"].hiddenStatuses, ["pending", "cancelled"])
  assert.deepEqual(getDirectoryState(store, "C:/A").hiddenStatuses, new Set(["pending", "cancelled"]))
  assert.deepEqual(getDirectoryState(store, "C:/B").hiddenStatuses, new Set())

  const toggledOff = setStatusHidden(store, "C:/A", "pending", false)
  assert.deepEqual(toggledOff["C:/A"].hiddenStatuses, ["cancelled"])
  assert.deepEqual(store["C:/A"].hiddenStatuses, ["pending", "cancelled"])

  const cleared = clearHiddenStatuses(toggledOff, "C:/A")
  assert.deepEqual(cleared["C:/A"].hiddenStatuses, [])
  assert.throws(() => setStatusHidden(store, "C:/A", "blocked", true), /unknown_status/)
})
